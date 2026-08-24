import { getLocationCookie, setLocationCookie } from "@/app/auth/actions";
import { session } from "@/lib/safeStorage";

export const saveUserLocation = async (shouldReload = true) => {
  const sessionKey = "location_session";
  const currentSession = session.get(sessionKey);
  const location = await getLocationCookie();
  const hasUserLocation = !!location;

  const pathname = window.location.pathname;
  const shouldAskLocation =
    pathname.startsWith("/qrScan") ||
    pathname.startsWith("/hotelsNear");

  if (navigator.geolocation && (!currentSession || !hasUserLocation) && shouldAskLocation) {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        try {
          if (latitude && longitude) {
            await setLocationCookie(latitude, longitude);
            session.set(sessionKey, "active");
            if (!hasUserLocation && shouldReload) {
              window.location.reload();
            }
          }
        } catch (error) {
          console.error("Error setting location:", error);
        }
      },
      (error) => {
        console.error("Geolocation error:", error);
      }
    );
  }
};
