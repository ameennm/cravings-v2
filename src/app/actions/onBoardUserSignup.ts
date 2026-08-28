"use server";

import { fetchFromHasura } from "@/lib/hasuraClient";
import { partnerMutation, partnerByEmailAndStoreQuery } from "@/api/auth";
import { addCategory } from "@/api/category";
import { insertMenuInChunks } from "@/lib/insertMenuInChunks";
import { setAuthCookie } from "@/app/auth/actions";
import { INSERT_QR_CODE } from "@/api/qrcodes";
import {
    NEW_PARTNER_FEATURE_FLAGS,
    NEW_PARTNER_ADMIN_DASHBOARD_VERSION,
    applyNewPartnerThemeDefaults,
    NEW_PARTNER_DELIVERY_RATE,
    resolveNewPartnerDeliveryRules,
    buildNewPartnerTrialSubscription,
} from "@/lib/newPartnerDefaults";

interface OnboardingData {
    partner: any;
    categories: Record<string, any>;
    menu: { items: Record<string, any> };
}

export const onBoardUserSignup = async (
    data: OnboardingData,
    options?: { skipAuthCookie?: boolean },
) => {
    try {
        const { partner, categories, menu } = data;

        // ── Already signed up? ────────────────────────────────────────────
        //
        // This action is the single insert point for both self-serve paths, and
        // neither of them checked. quickSignupFromGoogle spends 10-30s fetching
        // the Google listing, downloading photos, uploading to S3 and extracting
        // the menu BEFORE anything is created, so a person who thinks it has
        // hung — or refreshes, or opens a second tab — runs the whole thing
        // again. generateUniqueUsername then quietly suffixes the username, so
        // the one constraint that could have blocked the retry sidestepped
        // itself and a second live restaurant appeared. Ten owners hit this;
        // one produced three copies 11 seconds apart.
        //
        // Keyed on email + STORE NAME rather than email alone, because one owner
        // running several restaurants from one login is legitimate and does
        // happen. Only the same restaurant twice is the bug.
        //
        // Throws rather than returning the existing partner: this is a
        // "use server" action, i.e. a public RPC, and it sets an auth cookie.
        // Handing back an account because the caller named its email would be
        // account takeover.
        const email = String(partner?.email ?? "").trim();
        const storeName = String(partner?.store_name ?? "").trim();
        // _ilike gives case-insensitivity but also treats % and _ as wildcards,
        // and underscores are ordinary in an email address — unescaped,
        // "a_b@x.com" would match "axb@x.com" and refuse a signup that has
        // nothing to do with it. Escape them so the match is exact-but-case-blind.
        const escLike = (v: string) => v.replace(/([\\%_])/g, "\\$1");
        if (email && storeName) {
            try {
                const existing: any = await fetchFromHasura(partnerByEmailAndStoreQuery, {
                    email: escLike(email),
                    store_name: escLike(storeName),
                });
                if (existing?.partners?.length) {
                    throw new Error(
                        `An account for "${storeName}" already exists with this email. Sign in instead.`,
                    );
                }
            } catch (e) {
                // The duplicate error itself must always propagate, or the guard
                // would be defeated by its own error handling.
                if (e instanceof Error && e.message.includes("already exists")) throw e;
                // FAIL CLOSED. The instinct is to continue when the lookup breaks,
                // so a transient blip cannot cost a signup — that is what the
                // /get-started client does ("the backend will reject duplicates
                // anyway", which was untrue until this guard existed). But the
                // lookup and the insert hit the SAME Hasura: if the read just
                // failed, the write is unlikely to succeed either, so continuing
                // buys almost nothing. The two outcomes are not symmetrical —
                // refusing costs a retry, while proceeding blind can create a
                // second live restaurant that someone has to unpick by hand.
                console.error("[onboard] duplicate check failed, refusing:", e);
                throw new Error(
                    "We couldn't verify your account just now. Please try again in a moment.",
                );
            }
        }

        // 1. Create Partner
        // We assume the partner object structure matches what Hasura expects for partners_insert_input
        // and includes the referral_code and other fields set in get-started/page.tsx

        // Every new signup gets the 30-day trial. Caller-supplied feature_flags
        // / subscription_details (e.g. the /get-started wizard pre-fills a
        // free_plan stub) are intentionally overwritten — this server action is
        // the policy boundary for new-user defaults. Theme is normalised to the
        // v3 storefront + v2 checkout while preserving any colours the caller chose.
        const partnerPayload = {
            ...partner,
            // Store the SAME values the duplicate check just tested. The check
            // trims; this used to spread `partner` raw, so a store name typed
            // with a trailing space was stored untrimmed — it then matched
            // neither the trimmed _ilike guard on the next attempt nor an
            // otherwise-identical row in partners_email_store_unique, and the
            // duplicate slipped through the very guard meant to catch it.
            //
            // Trimmed but NOT lowercased: login matches email with _eq
            // (src/api/auth.ts:131), so folding the case here would lock out
            // anyone who signed up with a capital. Case is handled where it
            // belongs — _ilike in the guard, lower(email) in the index.
            ...(email ? { email } : {}),
            ...(storeName ? { store_name: storeName } : {}),
            feature_flags: NEW_PARTNER_FEATURE_FLAGS,
            subscription_details: buildNewPartnerTrialSubscription(partner?.country),
            theme: applyNewPartnerThemeDefaults(partner?.theme),
            // Default delivery pricing (first 4km ₹40, +₹10/km) and 10am–10pm
            // delivery/takeaway windows for every new partner. Honours a caller
            // that already provided canonical rules; otherwise uses the defaults.
            delivery_rules: resolveNewPartnerDeliveryRules(partner?.delivery_rules),
            delivery_rate: partner?.delivery_rate || NEW_PARTNER_DELIVERY_RATE,
            // Land new signups on the redesigned dashboard. Both self-serve paths
            // reach this action — the /get-started wizard and the Google-listing
            // quick signup — so setting it here covers them without either page
            // having to know the column exists. An explicit caller value still
            // wins, and superadmin's Admin Dashboard switch can move them later.
            admin_dashboard_version:
                partner?.admin_dashboard_version || NEW_PARTNER_ADMIN_DASHBOARD_VERSION,
            // referral_code is already in partner object from get-started
        };

        const partnerResponse = await fetchFromHasura(partnerMutation, {
            object: partnerPayload
        }) as any; // Type assertion since we don't have full generated types here

        if (!partnerResponse?.insert_partners_one) {
            throw new Error("Failed to create partner account");
        }

        const newPartnerId = partnerResponse.insert_partners_one.id;

        // Notify Thrisha via n8n webhook
        try {
            const username = partnerPayload.username || "";
            fetch("https://n8n.cravings.live/webhook/mail-to-thrisha", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: partnerPayload.name,
                    store_name: partnerPayload.store_name,
                    email: partnerPayload.email,
                    phone: partnerPayload.phone,
                    country: partnerPayload.country,
                    district: partnerPayload.district,
                    state: partnerPayload.state,
                    location: partnerPayload.location,
                    username,
                    menu_link: username ? `https://menuthere.com/${username}` : null,
                    partner_id: newPartnerId,
                }),
            }).catch(() => {}); // fire-and-forget, never block signup
        } catch {}

        // Set Auth Cookie to log them in immediately. Skipped when an admin
        // creates the partner on someone else's behalf (e.g. the super-admin
        // Create PP Partner page) — otherwise we'd overwrite the admin's own
        // session and log them in as the new partner.
        if (!options?.skipAuthCookie) {
            await setAuthCookie({
                id: newPartnerId,
                role: "partner",
                feature_flags: partnerPayload.feature_flags || "",
                status: "active",
            });
        }
        // 1.5 Create Default QR Code (Table 1)
        let firstQrCodeId = null;
        try {
            const qrResponse = await fetchFromHasura(INSERT_QR_CODE, {
                object: {
                    partner_id: newPartnerId,
                    table_number: 1,
                    qr_number: "1", // Assuming string or handled by DB default/type
                    created_at: new Date().toISOString(),
                    no_of_scans: 0
                }
            }) as any;

            if (qrResponse?.insert_qr_codes_one?.id) {
                firstQrCodeId = qrResponse.insert_qr_codes_one.id;
            }
        } catch (qrError) {
            console.error("Failed to create default QR code:", qrError);
            // Non-blocking, continue signup
        }

        // ── Everything past this point is NON-FATAL ──────────────────────
        //
        // The partner row is already committed, and the auth cookie already set,
        // by the time we reach here. Until now a failure importing categories or
        // menu items threw all the way out, so the caller told the person
        // "signup failed" while a perfectly good — if empty — restaurant sat in
        // the database. They retried and got a SECOND account. That is the whole
        // duplicate-signup story: the first copy has 0 menu items, the retries
        // have 38.
        //
        // The QR step above already behaves this way, and so does the welcome
        // email below. Categories and the menu were the only steps left that
        // could turn a partly-finished signup into a reported failure.
        //
        // Failing softly is strictly better here: the owner lands in a working
        // dashboard with an empty menu they can see and re-import, instead of a
        // dead end. It matters more now the duplicate guard exists — a retry is
        // REFUSED, so throwing here would strand them with an account they
        // cannot finish.
        const warnings: string[] = [];
        try {
        // 2. Create Categories
        // We need to map the temporary IDs (or names) to the real IDs created
        const categoryMap: Record<string, string> = {};

        // Convert categories object to array
        const categoriesList = Object.values(categories);

        // Hasura addCategory mutation expects an array of objects
        // We'll create them one by one or in batch. The addCategory API takes an array.
        // We need to map them back so we know which temp ID corresponds to which real ID.
        // Since addCategory returns { name, id }, if names are unique we can map by name.

        const validCategories = categoriesList.map((cat: any) => ({
            name: cat.name.toLowerCase().trim().replace(/ /g, "_"), // matching store logic
            partner_id: newPartnerId,
            priority: cat.priority,
            is_active: true
        }));

        if (validCategories.length > 0) {
            const categoriesResponse = await fetchFromHasura(addCategory, {
                category: validCategories
            }) as any;

            if (categoriesResponse?.insert_category?.returning) {
                categoriesResponse.insert_category.returning.forEach((cat: any) => {
                    // Map the original name (normalized) to the new ID
                    // The get-started page uses the original capitalized name as key in categoriesData
                    // We need to find the original key that corresponds to this created category.
                    // The creation normalizes the name.
                    // Let's create a map based on the normalized name.
                    categoryMap[cat.name] = cat.id;
                });
            }
        }

        // 3. Create Menu Items
        const menuItemsList = Object.values(menu.items);

        const menuPayload = menuItemsList.map((item: any) => {
            // Find the category ID. 
            // item.category is the category OBJECT from get-started.
            // We need to normalize its name to find it in our map.
            const catName = item.category.name.toLowerCase().trim().replace(/ /g, "_");
            const categoryId = categoryMap[catName];

            if (!categoryId) {
                console.warn(`Category ID not found for ${catName}, item: ${item.name}`);
                return null;
            }

            return {
                name: item.name,
                category_id: categoryId,
                image_url: item.image_url || "",
                partner_id: newPartnerId,
                price: item.price || 0,
                description: item.description || "",
                is_available: true,
                is_veg: item.is_veg,
                variants: item.variants || [],
                priority: item.priority || 0
            };
        }).filter(item => item !== null);

        if (menuPayload.length > 0) {
            // Batched, not one giant mutation — a 49-item menu made Hasura
            // answer 500 with an empty body and the signup lost the whole menu.
            // See src/lib/insertMenuInChunks.ts.
            await insertMenuInChunks(menuPayload as Record<string, unknown>[]);
        }
        } catch (menuError) {
            console.error(
                "onBoardUserSignup: partner created but its menu import failed",
                menuError,
            );
            warnings.push(
                "Your account is ready, but the menu could not be imported. Add or re-upload it from the Menu screen.",
            );
        }

        // Send Welcome Email
        try {
            const planName = partnerPayload.subscription_details?.plan?.name || "Free Trial";
            const { sendWelcomeEmail } = await import("@/lib/email"); // Dynamic import to avoid issues if lib not present? No, standard import is fine usually.

            // Build menu link
            const storeName = partnerPayload.store_name || partnerPayload.name;
            const menuLink = firstQrCodeId
                ? `https://menuthere.com/qrScan/${storeName.replace(/ /g, "-")}/${firstQrCodeId}`
                : undefined;

            await sendWelcomeEmail(partnerPayload.email, {
                partnerName: partnerPayload.name,
                planName: planName,
                loginLink: "https://menuthere.com/login",
                menuLink: menuLink
            });
        } catch (emailError) {
            console.error("Failed to send welcome email:", emailError);
            // Don't block signup success
        }

        // Return success
        return { success: true, partnerId: newPartnerId, firstQrCodeId, warnings };

    } catch (error) {
        console.error("onBoardUserSignup Error:", error);
        throw error;
    }
};