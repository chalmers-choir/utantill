export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch("/api/songs" + path, options);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw Error(body?.message || "Unable to load song data. Check your connection.");
  return body;
}
