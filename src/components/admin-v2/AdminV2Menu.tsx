"use client";

import { useState, useEffect, useMemo } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { useMenuStore, MenuItem } from "@/store/menuStore_hasura";
import { useAuthStore, Partner } from "@/store/authStore";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem as SelectOption,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Switch } from "@/components/ui/switch";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import {
  Search,
  Edit,
  Plus,
  ChevronRight,
  ArrowUpDown,
  Power,
  Check,
  X,
  Trash2,
  ImagePlus,
  Loader2,
  Crown,
  CornerDownRight,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import Img from "../Img";
import { formatPrice } from "@/lib/constants";
import { AdminV2EditMenuItem } from "./AdminV2EditMenuItem";
import { AdminV2ItemRecommendations } from "./AdminV2ItemRecommendations";
import { AdminV2AddMenuItem } from "./AdminV2AddMenuItem";
import { AdminV2PriorityChanger } from "./AdminV2PriorityChanger";
import { AdminV2AvailabilityManager } from "./AdminV2AvailabilityManager";
import { AdminV2AddCategory } from "./AdminV2AddCategory";
import { toast } from "sonner";
import {
  formatDisplayName,
  useCategoryStore,
  type Category,
} from "@/store/categoryStore_hasura";
import {
  buildCategoryTree,
  collectCategories,
  type CategorisedItem,
  type CategoryNode,
  type TreeCategory,
} from "@/lib/categoryTree";
import { fetchFromHasura } from "@/lib/hasuraClient";
import { fillOneItemFromGoogle } from "@/app/actions/googleImageFallback";
import { runPool } from "@/lib/runPool";
import { isFreePlan as checkIsFreePlan } from "@/lib/getPlanLimits";

/**
 * One accordion row — a category, or one of its subcategories.
 *
 * Menus are two levels deep (`buildCategoryTree` enforces it), so `children` is
 * only ever populated on a top-level category.
 */
interface MenuNode {
  id: string;
  name: string;
  /** Items filed directly on THIS category, already filtered. */
  items: MenuItem[];
  children: MenuNode[];
  /** Items here and in every subcategory — what the header pill counts. */
  count: number;
  active: boolean;
  kept: boolean;
}

export function AdminV2Menu() {
  const {
    items: menu,
    fetchMenu,
    updateItem,
    patchImageLocal,
    groupItems,
    deleteCategoryAndItems,
  } = useMenuStore();
  const { userData } = useAuthStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "all" | "available" | "unavailable"
  >("all");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [recommendingItemId, setRecommendingItemId] = useState<string | null>(
    null,
  );
  const [lastEditedItemId, setLastEditedItemId] = useState<string | null>(null);
  const [isPriorityMode, setIsPriorityMode] = useState(false);
  const [isAvailabilityMode, setIsAvailabilityMode] = useState(false);

  // Quick-access deep link from the dashboard: ?menuPanel=availability|priority
  // auto-opens that sub-panel. The param is consumed (removed) once handled so
  // closing the panel doesn't immediately reopen it. Works on fresh load and
  // when the kept-alive Menu view is re-shown (effect keys on the query string).
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const panel = searchParams.get("menuPanel");
    if (panel !== "availability" && panel !== "priority") return;
    if (panel === "availability") {
      setIsAvailabilityMode(true);
      setIsPriorityMode(false);
    } else {
      setIsPriorityMode(true);
      setIsAvailabilityMode(false);
    }
    const params = new URLSearchParams(Array.from(searchParams.entries()));
    params.delete("menuPanel");
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [searchParams, router, pathname]);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const { updateCategory, categories, fetchCategories, fetchCategoryTree } =
    useCategoryStore();
  const [editingCategory, setEditingCategory] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [activeAccordionItems, setActiveAccordionItems] = useState<string[]>(
    [],
  );

  // State for "Get all images" feature
  const [isFetchingImages, setIsFetchingImages] = useState(false);
  const [imagesFetchedCount, setImagesFetchedCount] = useState(0);
  const [totalItemsToFetch, setTotalItemsToFetch] = useState(0);
  const [isGoogleLinked, setIsGoogleLinked] = useState(false);

  const partner = userData as Partner;
  // Petpooja partners' menu (items, categories, prices, variants, offers) is
  // owned by Petpooja and synced in — so adding/editing those here is disabled.
  const isPetpooja = !!partner?.petpooja_restaurant_id;
  const planId = partner?.subscription_details?.plan?.id;
  const isFreePlan = checkIsFreePlan(planId);

  // Check Google Link Status
  useEffect(() => {
    if (userData?.id) {
      fetch(`/api/google-business/locations?partnerId=${userData.id}`)
        .then((res) => res.json())
        .then((data) => {
          if (data.linkedLocationId) {
            setIsGoogleLinked(true);
          }
        })
        .catch((err) => console.error("Failed to check Google status", err));
    }
  }, [userData?.id]);

  useEffect(() => {
    if (userData?.id) {
      fetchMenu();
      fetchCategories(userData.id);
    }
  }, [userData, fetchMenu, fetchCategories]);

  /**
   * The category list the store holds comes from `getPartnerCategories`, which
   * filters on the `menus` relationship — so a category with no items of its
   * own never comes back. A PARENT normally has none (its children hold them),
   * which is why a parent category was missing from this screen entirely while
   * its subcategories sat at the top level pretending to be categories.
   *
   * `getPartnerCategoryTree` behind `fetchCategoryTree` is the query written
   * for exactly that. Kept in local state rather than pushed into the store,
   * because the store's list feeds other screens that expect the has-items
   * filter.
   */
  const [treeCategories, setTreeCategories] = useState<Category[]>([]);
  const [treeToken, setTreeToken] = useState(0);
  useEffect(() => {
    if (!userData?.id) return;
    let alive = true;
    fetchCategoryTree(userData.id)
      .then((list) => {
        if (alive) setTreeCategories(list);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [userData?.id, fetchCategoryTree, treeToken]);

  /** One list: the store's rows win (mutations patch those in place), the tree
   *  fills in the categories that query cannot see. */
  const allCategories = useMemo(() => {
    const byId = new Map<string, Category>();
    for (const c of treeCategories) byId.set(c.id, c);
    for (const c of categories) byId.set(c.id, { ...byId.get(c.id), ...c });
    return [...byId.values()];
  }, [treeCategories, categories]);

  /**
   * Every category, keyed by ID, with its own items already put through the
   * search box and the availability filter.
   *
   * By id rather than by the display name `groupedItems` uses: two categories
   * may share a name — a subcategory and its parent especially — and a
   * name-keyed bucket silently merges them into a single row.
   */
  const itemsByCategory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const own = new Map<string, MenuItem[]>();
    for (const item of menu) {
      const id = item.category?.id;
      if (!id) continue;
      const list = own.get(id);
      if (list) list.push(item);
      else own.set(id, [item]);
    }
    for (const list of own.values()) {
      list.sort((a, b) => (a.priority || 0) - (b.priority || 0));
    }

    const out = new Map<
      string,
      { items: MenuItem[]; active: boolean; kept: boolean }
    >();
    const seen = new Set<string>();

    // A subcategory answers to its parent's name too: matching a category has
    // always pulled in everything filed under it, and what is filed under a
    // parent is its subcategories.
    const parentNameOf = new Map<string, string>();
    for (const c of allCategories) {
      if (!c.parent_id) continue;
      const parent = allCategories.find((x) => x.id === c.parent_id);
      if (parent) parentNameOf.set(c.id, parent.name);
    }
    // Both spellings — the row is LABELLED "Kerala Classics And Beverages" but
    // stored as "kerala_classics_and_beverages".
    const spellingMatches = (name: string) =>
      name.toLowerCase().includes(q) ||
      formatDisplayName(name).toLowerCase().includes(q);

    const consider = (
      id: string,
      rawName: string,
      isActive: boolean,
      items: MenuItem[],
    ) => {
      if (seen.has(id)) return;
      seen.add(id);
      const parentName = parentNameOf.get(id);
      const nameMatches =
        spellingMatches(rawName) ||
        (!!parentName && spellingMatches(parentName));

      // Inactive category: off as a whole, so its items are never "available".
      if (!isActive) {
        if (availabilityFilter === "available") {
          out.set(id, { items: [], active: false, kept: false });
          return;
        }
        const matching = items.filter(
          (item) => nameMatches || item.name.toLowerCase().includes(q),
        );
        // `items.length > 0`: an EMPTY category has never been listed here and
        // still is not. A parent with no items of its own is rescued by its
        // children when the tree is assembled.
        const kept =
          items.length > 0 && (!q || nameMatches || matching.length > 0);
        out.set(id, { items: q ? matching : items, active: false, kept });
        return;
      }

      const rows = items.filter((item) => {
        const matchesSearch =
          nameMatches || item.name.toLowerCase().includes(q);
        const matchesAvailability =
          availabilityFilter === "all" ||
          (availabilityFilter === "available" && item.is_available) ||
          (availabilityFilter === "unavailable" && !item.is_available);
        return matchesSearch && matchesAvailability;
      });

      const kept =
        items.length > 0 &&
        (availabilityFilter === "all" || rows.length > 0) &&
        (!q || nameMatches || rows.length > 0);
      out.set(id, { items: rows, active: true, kept });
    };

    for (const c of allCategories) {
      consider(c.id, c.name, c.is_active !== false, own.get(c.id) || []);
    }
    // Anything an item points at that the category lists have not loaded yet,
    // so a slow fetch cannot blank the menu.
    for (const [id, items] of own) {
      const c = items[0]?.category;
      if (c) consider(id, c.name, c.is_active !== false, items);
    }
    return out;
  }, [menu, allCategories, searchQuery, availabilityFilter]);

  /**
   * The two-level shape the accordion draws. `buildCategoryTree` is the same
   * helper the customer storefront uses, so the dashboard and the menu the
   * customer sees agree on what nests under what.
   */
  const tree = useMemo<MenuNode[]>(() => {
    const source: TreeCategory[] = allCategories.length
      ? allCategories
      : collectCategories(menu as unknown as CategorisedItem[]);

    const nodeFor = (n: CategoryNode): MenuNode => {
      const entry = itemsByCategory.get(n.id);
      const children = n.children.map(nodeFor).filter((c) => c.kept);
      const items = entry?.items ?? [];
      return {
        id: n.id,
        name: n.name,
        items,
        children,
        // A parent counts everything beneath it, or it would read "0 items"
        // while holding a subcategory full of them.
        count: items.length + children.reduce((a, c) => a + c.count, 0),
        active: entry?.active ?? true,
        kept: (entry?.kept ?? false) || children.length > 0,
      };
    };

    return buildCategoryTree(source)
      .map(nodeFor)
      .filter((n) => n.kept);
  }, [allCategories, menu, itemsByCategory]);

  // Auto-expand what the search matched, subcategories included.
  useEffect(() => {
    if (!searchQuery.trim()) return;
    const ids: string[] = [];
    for (const node of tree) {
      ids.push(node.id);
      for (const child of node.children) ids.push(child.id);
    }
    setActiveAccordionItems(ids);
  }, [searchQuery, tree]);

  useEffect(() => {
    if (lastEditedItemId) {
      // Open everything between the top level and the edited item: for an item
      // in a SUBcategory that is the subcategory AND its parent, or the row
      // stays hidden inside a collapsed card and the scroll finds nothing.
      const toOpen: string[] = [];
      for (const node of tree) {
        if (node.items.some((i) => i.id === lastEditedItemId))
          toOpen.push(node.id);
        for (const child of node.children) {
          if (child.items.some((i) => i.id === lastEditedItemId)) {
            toOpen.push(node.id, child.id);
          }
        }
      }
      const missing = toOpen.filter((id) => !activeAccordionItems.includes(id));
      if (missing.length)
        setActiveAccordionItems((prev) => [...prev, ...missing]);

      // Give a small timeout to ensure the DOM is updated and the accordion is expanded
      const timer = setTimeout(() => {
        const element = document.getElementById(
          `menu-item-${lastEditedItemId}`,
        );
        if (element) {
          element.scrollIntoView({ behavior: "smooth", block: "center" });
          // Highlight the item briefly for better visibility
          element.classList.add("bg-muted");
          setTimeout(() => element.classList.remove("bg-muted"), 2000);
          setLastEditedItemId(null);
        }
      }, 300); // 300ms delay to allow for re-rendering and expansion
      return () => clearTimeout(timer);
    }
  }, [lastEditedItemId, tree, activeAccordionItems]);

  // Simple item on/off (is_available). Turning ON also clears any pending
  // scheduled auto-reactivation. Goes through the shared menu store, so the
  // change is mirrored in the Availability manager (and vice-versa).
  const handleAvailabilityToggle = async (item: MenuItem) => {
    const currentlyAvailable = item.is_available !== false;
    const patch: Partial<MenuItem> = currentlyAvailable
      ? { is_available: false }
      : { is_available: true, reactivate_at: null };
    try {
      await updateItem(item.id!, patch);
    } catch (error) {
      console.error("Failed to update availability:", error);
      toast.error("Failed to update availability");
    }
  };

  // Simple category on/off (is_active). Uses the category store's updateCategory
  // so both stores stay in sync and the change mirrors the Availability manager.
  const handleCategoryActiveToggle = async (
    categoryId: string,
    items: MenuItem[],
  ) => {
    const categoryFromStore = allCategories.find((c) => c.id === categoryId);
    const currentActive = categoryFromStore
      ? categoryFromStore.is_active !== false
      : items[0]?.category?.is_active !== false;
    const nextActive = !currentActive;
    try {
      if (categoryFromStore) {
        await updateCategory({ ...categoryFromStore, is_active: nextActive });
      } else if (items[0]?.category) {
        const c = items[0].category;
        await updateCategory({
          id: categoryId,
          name: c.name,
          priority: c.priority,
          is_active: nextActive,
          visibility_config: c.visibility_config,
        });
      }
      toast.success(`Category ${nextActive ? "enabled" : "disabled"}`);
      // A parent that owns no items lives only in the local tree list, which
      // updateCategory cannot patch in place — so re-read it.
      setTreeToken((n) => n + 1);
    } catch (error) {
      console.error("Failed to update category:", error);
      toast.error("Failed to update category");
    }
  };

  // Handler for "Get all images" — fetch 1-by-1 and apply each as it returns.
  const handleGetAllImages = async () => {
    const itemsWithoutImages = menu.filter((item) => !item.image_url);

    if (itemsWithoutImages.length === 0) {
      toast.info("All items already have images!");
      return;
    }

    setIsFetchingImages(true);
    setTotalItemsToFetch(itemsWithoutImages.length);
    setImagesFetchedCount(0);
    let done = 0;
    const bump = (n = 1) => {
      done += n;
      setImagesFetchedCount(done);
    };

    const SET_IMAGES = `mutation SetImages($updates: [menu_updates!]!) {
      update_menu_many(updates: $updates) { affected_rows }
    }`;

    try {
      // 1. Image-bank lookup — persist matches (one mutation) + reflect locally now.
      const uniqueNames = Array.from(
        new Set(itemsWithoutImages.map((i) => i.name).filter(Boolean)),
      );
      const { item_images } = await fetchFromHasura(
        `query BankImages($names: [String!]!) {
          item_images(where: { item_name: { _in: $names } }) {
            item_name
            image_url
          }
        }`,
        { names: uniqueNames },
      );
      const urlByName = new Map<string, string>();
      for (const row of (item_images as {
        item_name: string;
        image_url: string;
      }[]) || []) {
        const key = (row.item_name || "").trim().toLowerCase();
        if (key && row.image_url && !urlByName.has(key))
          urlByName.set(key, row.image_url);
      }

      const matchedIds = new Set<string>();
      const bankUpdates: {
        where: { id: { _eq: string } };
        _set: { image_url: string };
      }[] = [];
      const bankByUrl = new Map<string, string[]>();
      for (const item of itemsWithoutImages) {
        const url = urlByName.get((item.name || "").trim().toLowerCase());
        if (url && item.id) {
          bankUpdates.push({
            where: { id: { _eq: item.id } },
            _set: { image_url: url },
          });
          matchedIds.add(item.id);
          const arr = bankByUrl.get(url) || [];
          arr.push(item.id);
          bankByUrl.set(url, arr);
        }
      }
      const bankFound = bankUpdates.length;
      if (bankFound > 0) {
        await fetchFromHasura(SET_IMAGES, { updates: bankUpdates });
        for (const [url, ids] of bankByUrl) patchImageLocal(ids, url);
        bump(bankFound);
      }

      // 2. Misses → fetch from Google ONE BY ONE (bounded concurrency); persist +
      //    reflect each image the moment it returns.
      const missGroups = new Map<
        string,
        { ids: string[]; category_name?: string }
      >();
      for (const m of itemsWithoutImages) {
        if (!m.id || matchedIds.has(m.id)) continue;
        const name = (m.name || "").trim();
        if (!name) continue;
        const g = missGroups.get(name) || {
          ids: [],
          category_name: m.category?.name,
        };
        g.ids.push(m.id);
        missGroups.set(name, g);
      }

      let googleFound = 0;
      if (missGroups.size > 0 && userData?.id) {
        const partnerName =
          (userData as Partner)?.name?.trim() ||
          (userData as Partner)?.store_name?.trim() ||
          "Partner";
        await runPool([...missGroups.keys()], 6, async (name) => {
          const g = missGroups.get(name)!;
          const r = await fillOneItemFromGoogle(userData!.id, partnerName, {
            id: g.ids[0],
            name,
            category_name: g.category_name,
          });
          if (r?.image_url) {
            googleFound += g.ids.length;
            await fetchFromHasura(SET_IMAGES, {
              updates: g.ids.map((id) => ({
                where: { id: { _eq: id } },
                _set: { image_url: r.image_url },
              })),
            });
            patchImageLocal(g.ids, r.image_url);
          }
          bump(g.ids.length);
        });
      }

      const found = bankFound + googleFound;
      const notFound = itemsWithoutImages.length - found;
      if (found > 0) {
        const parts: string[] = [];
        if (bankFound > 0) parts.push(`${bankFound} from the image bank`);
        if (googleFound > 0) parts.push(`${googleFound} from Google`);
        toast.success(
          `Added images to ${found} item${found === 1 ? "" : "s"}${
            parts.length ? ` (${parts.join(", ")})` : ""
          }!`,
        );
      }
      if (notFound > 0) {
        toast.info(
          `${notFound} item${notFound === 1 ? "" : "s"} had no image found.`,
        );
      }
    } catch (error) {
      console.error("Get all images failed:", error);
      toast.error("Failed to fetch images.");
    } finally {
      setIsFetchingImages(false);
    }
  };

  /**
   * The item table inside an expanded row.
   *
   * Lifted out of the accordion so a SUBcategory renders its items exactly the
   * way a top-level category does, instead of a second copy of the table
   * drifting out of step with this one.
   */
  const renderItemTable = (node: MenuNode) => {
    const items = node.items;
    return (
      <>
        {items.length === 0 ? (
          <div className="text-center py-6 text-sm text-muted-foreground">
            No {availabilityFilter !== "all" ? availabilityFilter : ""} items in
            this category.
          </div>
        ) : (
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50">
                  <TableHead className="w-[80px]">Image</TableHead>
                  <TableHead className="w-[200px]">Name</TableHead>
                  <TableHead className="w-[120px]">Price</TableHead>
                  <TableHead className="hidden md:table-cell">
                    Description
                  </TableHead>
                  <TableHead className="w-[100px] text-center">
                    Available
                  </TableHead>
                  <TableHead className="w-[110px] text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id} id={`menu-item-${item.id}`}>
                    <TableCell>
                      <div className="h-12 w-12 rounded-md overflow-hidden bg-muted">
                        {item.image_url ? (
                          <Img
                            src={item.image_url}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground">
                            No Img
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="font-medium">
                      <div>{item.name}</div>
                      {item.variants && item.variants.length > 0 && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {item.variants.length} variants
                        </div>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {(userData as Partner)?.currency || "₹"}
                        {item.variants && item.variants.length > 0 ? (
                          <span>
                            {formatPrice(
                              Math.min(...item.variants.map((v) => v.price)),
                              userData?.id,
                            )}
                            <span className="text-xs font-normal text-muted-foreground ml-1">
                              onwards
                            </span>
                          </span>
                        ) : (
                          formatPrice(item.price, userData?.id)
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell max-w-[300px]">
                      <p
                        className="truncate text-sm text-muted-foreground"
                        title={item.description}
                      >
                        {item.description || "-"}
                      </p>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex justify-center">
                        <Switch
                          checked={item.is_available !== false}
                          onCheckedChange={() => handleAvailabilityToggle(item)}
                          aria-label={`Turn ${item.name} ${item.is_available !== false ? "off" : "on"}`}
                        />
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="relative"
                          title="Manage recommendations"
                          onClick={() => setRecommendingItemId(item.id!)}
                        >
                          <Sparkles className="h-4 w-4" />
                          {(item.recommendations?.length ?? 0) > 0 && (
                            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                              {item.recommendations!.length}
                            </span>
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Edit item"
                          onClick={() => setEditingItemId(item.id!)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </>
    );
  };

  const handleSaveCategory = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editingCategory) return;

    try {
      // The category list first: a PARENT usually owns no items at all, so
      // looking it up through the item list found nothing and the rename was
      // silently dropped.
      const currentCategory =
        allCategories.find((c) => c.id === editingCategory.id) ??
        menu.find((i) => i.category?.id === editingCategory.id)?.category;

      if (!currentCategory) return;

      await updateCategory({
        id: editingCategory.id,
        name: editingCategory.name,
        priority: currentCategory.priority,
        is_active: currentCategory.is_active,
      });

      toast.success("Category updated");
      setEditingCategory(null);
      setTreeToken((n) => n + 1);
      // Refresh menu to reflect changes if needed, though updateCategory handles local update
    } catch (error) {
      console.error(error);
      toast.error("Failed to update category");
    }
  };

  if (isPriorityMode) {
    return <AdminV2PriorityChanger onBack={() => setIsPriorityMode(false)} />;
  }

  if (isAvailabilityMode) {
    return (
      <AdminV2AvailabilityManager
        onBack={() => {
          groupItems();
          setIsAvailabilityMode(false);
        }}
      />
    );
  }

  if (isAddingItem) {
    return <AdminV2AddMenuItem onBack={() => setIsAddingItem(false)} />;
  }

  if (isAddingCategory) {
    return <AdminV2AddCategory onBack={() => setIsAddingCategory(false)} />;
  }

  if (editingItemId) {
    const itemToEdit = menu.find((item) => item.id === editingItemId);
    if (itemToEdit) {
      return (
        <AdminV2EditMenuItem
          item={itemToEdit}
          onBack={(savedItemId) => {
            setEditingItemId(null);
            if (savedItemId) {
              setLastEditedItemId(savedItemId);
            }
          }}
        />
      );
    }
  }

  if (recommendingItemId) {
    const itemForRecs = menu.find((item) => item.id === recommendingItemId);
    if (itemForRecs) {
      return (
        <AdminV2ItemRecommendations
          item={itemForRecs}
          onBack={(savedItemId) => {
            setRecommendingItemId(null);
            if (savedItemId) {
              setLastEditedItemId(savedItemId);
            }
          }}
        />
      );
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Menu Management
          </h1>
          <div className="flex gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                placeholder="Search items..."
                className="pl-8"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <Select
              value={availabilityFilter}
              onValueChange={(value: "all" | "available" | "unavailable") =>
                setAvailabilityFilter(value)
              }
            >
              <SelectTrigger className="w-[140px]">
                <SelectValue placeholder="Availability" />
              </SelectTrigger>
              <SelectContent>
                <SelectOption value="all">All</SelectOption>
                <SelectOption value="available">Available</SelectOption>
                <SelectOption value="unavailable">Unavailable</SelectOption>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setIsAvailabilityMode(true)}>
            <Power className="h-4 w-4 mr-2" />
            Manage Availability
            {isFreePlan && (
              <Crown className="h-3.5 w-3.5 ml-1 text-yellow-500" />
            )}
          </Button>
          <Button variant="outline" onClick={() => setIsPriorityMode(true)}>
            <ArrowUpDown className="h-4 w-4 mr-2" />
            Change Priority
            {isFreePlan && (
              <Crown className="h-3.5 w-3.5 ml-1 text-yellow-500" />
            )}
          </Button>
          {!isPetpooja && (
            <>
              <Button variant="outline" onClick={() => setIsAddingItem(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Add Item
              </Button>
              <Button
                variant="outline"
                onClick={() => setIsAddingCategory(true)}
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Category
              </Button>
            </>
          )}
          {partner?.username && (
            <Button
              variant="outline"
              onClick={() => window.open(`/${partner.username}`, "_blank")}
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              View Menu
            </Button>
          )}
          {isGoogleLinked && (
            <Button
              onClick={async () => {
                const lastSync = localStorage.getItem(
                  `google_sync_${userData?.id}`,
                );
                const today = new Date().toDateString();
                if (lastSync === today) {
                  toast.info("You can only sync to Google once per day.");
                  return;
                }

                if (
                  !(await confirmDialog({
                    title: "Sync menu to Google?",
                    description: "This can be done once per day.",
                    confirmText: "Sync",
                  }))
                )
                  return;

                const toastId = toast.loading("Syncing to Google...");
                try {
                  const res = await fetch("/api/google-business/menu/push", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      partnerId: userData?.id,
                      locationId: "auto",
                    }),
                  });
                  const data = await res.json();

                  if (data.success) {
                    localStorage.setItem(`google_sync_${userData?.id}`, today);
                    toast.success("Menu synced to Google successfully!");
                  } else {
                    toast.error("Sync failed: " + data.error);
                  }
                } catch (e) {
                  toast.error("Sync failed");
                } finally {
                  toast.dismiss(toastId);
                }
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              <img
                src="https://www.gstatic.com/images/branding/product/1x/google_my_business_48dp.png"
                alt="GMB"
                className="w-4 h-4 mr-2"
              />
              Sync to Google
            </Button>
          )}
          {
            <Button
              variant="outline"
              onClick={handleGetAllImages}
              disabled={isFetchingImages}
            >
              {isFetchingImages ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  {imagesFetchedCount}/{totalItemsToFetch}
                </>
              ) : (
                <>
                  <ImagePlus className="h-4 w-4 mr-2" />
                  Get all images
                </>
              )}
            </Button>
          }
        </div>
      </div>

      <div className="space-y-4">
        {tree.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground">
            No menu items found.
          </div>
        ) : (
          <Accordion
            type="multiple"
            className="space-y-4"
            value={activeAccordionItems}
            onValueChange={setActiveAccordionItems}
          >
            {tree.map((node) => {
              const category = node.name;
              const categoryId = node.id;
              const items = node.items;
              const isCategoryActive = node.active;
              return (
                <AccordionItem
                  key={node.id}
                  value={node.id}
                  className="border rounded-lg bg-card px-4"
                >
                  <AccordionTrigger
                    className="hover:no-underline py-4 group"
                    extraAction={
                      categoryId ? (
                        <div className="flex items-center gap-2">
                          <span className="hidden sm:inline text-xs font-normal text-muted-foreground">
                            {isCategoryActive ? "On" : "Off"}
                          </span>
                          <Switch
                            checked={isCategoryActive}
                            onCheckedChange={() =>
                              handleCategoryActiveToggle(categoryId, items)
                            }
                            aria-label={`Turn ${formatDisplayName(category)} ${isCategoryActive ? "off" : "on"}`}
                          />
                        </div>
                      ) : undefined
                    }
                  >
                    <div className="flex items-center gap-3 overflow-hidden flex-1">
                      {editingCategory?.id === categoryId ? (
                        <div
                          className="flex items-center gap-2 flex-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Input
                            value={editingCategory.name}
                            onChange={(e) =>
                              setEditingCategory({
                                ...editingCategory,
                                name: e.target.value,
                              })
                            }
                            className="h-8 w-full max-w-[200px]"
                            autoFocus
                          />
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
                            onClick={handleSaveCategory}
                          >
                            <Check className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-100"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingCategory(null);
                            }}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-2">
                            <h2 className="text-base sm:text-xl font-semibold capitalize truncate">
                              <span className="sm:hidden">
                                {formatDisplayName(category).length > 10
                                  ? `${formatDisplayName(category).slice(0, 10)}...`
                                  : formatDisplayName(category)}
                              </span>
                              <span className="hidden sm:inline">
                                {formatDisplayName(category)}
                              </span>
                            </h2>
                            {!isPetpooja && (
                              <>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-6 w-6 transition-opacity"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingCategory({
                                      id: categoryId!,
                                      name: formatDisplayName(category),
                                    });
                                  }}
                                >
                                  <Edit className="h-3 w-3" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-6 w-6 transition-opacity text-destructive hover:text-destructive hover:bg-destructive/10"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (
                                      await confirmDialog({
                                        title: "Delete this category?",
                                        description:
                                          "This will permanently delete the category and all its items.",
                                        confirmText: "Delete category",
                                        destructive: true,
                                      })
                                    ) {
                                      deleteCategoryAndItems(
                                        categoryId!,
                                      ).finally(() =>
                                        setTreeToken((n) => n + 1),
                                      );
                                    }
                                  }}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </>
                            )}
                          </div>
                          <span className="text-sm font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full ml-auto sm:ml-0">
                            {node.count} {node.count === 1 ? "item" : "items"}
                          </span>
                          {node.children.length > 0 && (
                            <span className="hidden sm:inline text-sm font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                              {node.children.length}{" "}
                              {node.children.length === 1
                                ? "subcategory"
                                : "subcategories"}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="pt-2 pb-4">
                    {node.children.length > 0 ? (
                      <div className="space-y-3">
                        {/* Items filed on the PARENT itself still show, above
                            its subcategories — one partner files seven items
                            directly on a category that also has a child, and
                            they would otherwise disappear. */}
                        {node.items.length > 0 && renderItemTable(node)}
                        <Accordion
                          type="multiple"
                          className="space-y-2"
                          value={activeAccordionItems.filter((v) =>
                            node.children.some((c) => c.id === v),
                          )}
                          /* Merges into the shared open-set instead of
                             replacing it: this accordion only knows about its
                             own children, so assigning its value straight to
                             the state would close every other card. */
                          onValueChange={(vals: string[]) =>
                            setActiveAccordionItems((prev) => [
                              ...prev.filter(
                                (v) => !node.children.some((c) => c.id === v),
                              ),
                              ...vals,
                            ])
                          }
                        >
                          {node.children.map((child) => (
                            <AccordionItem
                              key={child.id}
                              value={child.id}
                              className="border rounded-md bg-muted/30 px-3"
                            >
                              <AccordionTrigger
                                className="hover:no-underline py-3 group"
                                extraAction={
                                  <div className="flex items-center gap-2">
                                    <span className="hidden sm:inline text-xs font-normal text-muted-foreground">
                                      {child.active ? "On" : "Off"}
                                    </span>
                                    <Switch
                                      checked={child.active}
                                      onCheckedChange={() =>
                                        handleCategoryActiveToggle(
                                          child.id,
                                          child.items,
                                        )
                                      }
                                      aria-label={`Turn ${formatDisplayName(child.name)} ${child.active ? "off" : "on"}`}
                                    />
                                  </div>
                                }
                              >
                                <div className="flex items-center gap-2 overflow-hidden flex-1">
                                  <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                  {editingCategory?.id === child.id ? (
                                    <div
                                      className="flex items-center gap-2 flex-1"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <Input
                                        value={editingCategory.name}
                                        onChange={(e) =>
                                          setEditingCategory({
                                            ...editingCategory,
                                            name: e.target.value,
                                          })
                                        }
                                        className="h-8 w-full max-w-[200px]"
                                        autoFocus
                                      />
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-100"
                                        onClick={handleSaveCategory}
                                      >
                                        <Check className="h-4 w-4" />
                                      </Button>
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-100"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setEditingCategory(null);
                                        }}
                                      >
                                        <X className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  ) : (
                                    <>
                                      <h3 className="text-sm sm:text-base font-medium capitalize truncate">
                                        {formatDisplayName(child.name)}
                                      </h3>
                                      {!isPetpooja && (
                                        <>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-6 w-6"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setEditingCategory({
                                                id: child.id,
                                                name: formatDisplayName(
                                                  child.name,
                                                ),
                                              });
                                            }}
                                          >
                                            <Edit className="h-3 w-3" />
                                          </Button>
                                          <Button
                                            size="icon"
                                            variant="ghost"
                                            className="h-6 w-6 text-destructive hover:text-destructive hover:bg-destructive/10"
                                            onClick={async (e) => {
                                              e.stopPropagation();
                                              if (
                                                await confirmDialog({
                                                  title:
                                                    "Delete this subcategory?",
                                                  description:
                                                    "This will permanently delete the subcategory and all its items.",
                                                  confirmText:
                                                    "Delete subcategory",
                                                  destructive: true,
                                                })
                                              ) {
                                                deleteCategoryAndItems(
                                                  child.id,
                                                ).finally(() =>
                                                  setTreeToken((n) => n + 1),
                                                );
                                              }
                                            }}
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </Button>
                                        </>
                                      )}
                                      <span className="text-xs font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full ml-auto sm:ml-0">
                                        {child.count}{" "}
                                        {child.count === 1 ? "item" : "items"}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </AccordionTrigger>
                              <AccordionContent className="pt-1 pb-3">
                                {renderItemTable(child)}
                              </AccordionContent>
                            </AccordionItem>
                          ))}
                        </Accordion>
                      </div>
                    ) : (
                      renderItemTable(node)
                    )}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </div>
    </div>
  );
}
