import axios from "axios";
import { API_BASE } from "./config";
import { getActiveLocationId } from "./activeLocationId";

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// Every request says which location it's for; the backend refuses
// location-scoped calls without it (see LocationProvider in location.tsx).
api.interceptors.request.use((config) => {
  const locationId = getActiveLocationId();
  if (locationId !== null) config.headers.set("X-Location-Id", String(locationId));
  return config;
});
