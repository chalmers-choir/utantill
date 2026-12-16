export class SongRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch("/api/songs" + path, options);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body)
    throw new SongRequestError(
      res.status,
      body?.message ||
        (res.status === 413
          ? "The file or score exceeds this server’s upload limit."
          : "Unable to load song data. Check your connection."),
    );
  return body;
}
