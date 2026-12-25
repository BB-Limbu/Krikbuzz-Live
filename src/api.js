const API = import.meta.env.VITE_API_URL || "http://localhost:4000";
export const WS = import.meta.env.VITE_WS_URL || "ws://localhost:4000";

export async function api(path, options = {}) {
  const token = localStorage.getItem("krikbuzz_token");
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}


export default api;