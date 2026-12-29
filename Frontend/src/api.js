const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? "http://localhost:8000" : "https://fastapi-f1-lz8j.onrender.com");

export const getSchedule = async (year = 2024) => {
  const res = await fetch(`${API_BASE_URL}/races/${year}`);
  if (!res.ok) throw new Error("Failed to fetch schedule");
  return res.json();
};

export const getDriverResults = async (year = 2024, gp = "Monaco") => {
  const res = await fetch(`${API_BASE_URL}/drivers/${year}/${gp}`);
  if (!res.ok) throw new Error("Failed to fetch driver results");
  return res.json();
};

export const getFavorites = async () => {
  const res = await fetch(`${API_BASE_URL}/favorites`);
  if (!res.ok) throw new Error("Failed to fetch favorites");
  return res.json();
};

export const addFavorite = async (driverData) => {
  const res = await fetch(`${API_BASE_URL}/favorites`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(driverData),
  });
  if (!res.ok) throw new Error("Failed to add favorite");
  return res.json();
};

export const deleteFavorite = async (driverCode) => {
  const res = await fetch(`${API_BASE_URL}/favorites/${driverCode}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("Failed to remove favorite");
};

export async function getStrategy(date, signal) {
  const response = await fetch(`${API_BASE_URL}/strategy/${date}`, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.detail || "Unable to load strategy.");
  return data;
}

export async function getPitPlan(date, params, signal) {
  const query = new URLSearchParams(params)
  const res = await fetch(`${API_BASE_URL}/strategy/${date}/pit?${query}`, { signal })
  if (!res.ok) throw new Error('Pit prediction unavailable. Try again shortly.')
  return res.json()
}

export async function simulateRace(date, scenario, signal) {
  const response = await fetch(`${API_BASE_URL}/strategy/${date}/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(scenario),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Check your stop laps and tyre choices.')
  return data
}

export async function getBoard(path, signal) {
  const response = await fetch(API_BASE_URL + path, { signal, cache: 'no-store' })
  const data = await response.json()
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Timing unavailable.')
  return data
}
