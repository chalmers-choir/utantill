export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = sessionStorage.utantillToken;
  const res = await fetch("/api/songs" + path, {
    ...options,
    headers: {
      ...options?.headers,
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  });
  if (res.status === 401) {
    const value = window.prompt("Enter the library admin token to make changes.");
    if (value) {
      sessionStorage.utantillToken = value;
      return request(path, options);
    }
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw Error(body?.message || "Unable to load song data. Check your connection.");
  return body;
}
