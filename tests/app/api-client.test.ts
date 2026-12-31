import { afterEach, expect, test } from "bun:test";
import { client } from "../../apps/web/src/api/generated/client.gen";
import { getSession, savePractice } from "../../apps/web/src/api/client";
import { getSong, importSong, saveSong, SongRequestError } from "../../apps/web/src/features/library/client";
import { fromLegacy } from "@utantill/core/score";
import { demo } from "@utantill/core/music";

const config = client.getConfig();
afterEach(() => client.setConfig(config));

function respond(handler: (request: Request) => Response | Promise<Response>) {
  client.setConfig({
    baseUrl: "https://utantill.example",
    fetch: Object.assign(
      async (request: RequestInfo | URL) => handler(request instanceof Request ? request : new Request(request)),
      {
        preconnect: fetch.preconnect,
      },
    ),
  });
}

test("session reads use same-origin credentials and do not cache", async () => {
  respond((request) => {
    expect(request.url).toBe("https://utantill.example/api/auth/session");
    expect(client.getConfig().credentials).toBe("same-origin");
    expect(request.cache).toBe("no-store");
    return Response.json({ enabled: true, local: false, user: null });
  });
  const result = await getSession({ cache: "no-store" });
  expect(result.error).toBeUndefined();
  expect(result.data?.enabled).toBe(true);
});

test("song paths are encoded and revision conflicts retain their status and message", async () => {
  respond(async (request) => {
    expect(request.url).toBe("https://utantill.example/api/songs/a%2Fb");
    expect(request.method).toBe("PUT");
    expect((await request.json()).revision).toBe(7);
    return Response.json({ message: "Newer revision", revision: 8 }, { status: 409 });
  });
  try {
    await saveSong("a/b", 7, fromLegacy(demo));
    throw Error("Expected conflict");
  } catch (error) {
    expect(error).toBeInstanceOf(SongRequestError);
    expect(error).toMatchObject({ status: 409, message: "Newer revision" });
  }
  respond(() => new Response("too big", { status: 413 }));
  await expect(getSong("song")).rejects.toMatchObject({
    status: 413,
    message: "The file or score exceeds this server’s upload limit.",
  });
});

test("multipart preview preserves the uploaded filename and JSON overrides", async () => {
  respond(async (request) => {
    expect(request.url).toBe("https://utantill.example/api/songs/import");
    const data = await request.formData();
    const file = data.get("file");
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe("song.xml");
    expect(data.get("mode")).toBe("preview");
    expect(data.get("overrides")).toBe('{"voice":"S1"}');
    expect(data.has("draft")).toBe(false);
    return Response.json({ score: fromLegacy(demo), assets: [], decisions: [] });
  });
  expect((await importSong(new File(["test"], "song.xml"), "preview", { voice: "S1" })).assets).toEqual([]);
});

test("practice upload supports both ordinary and split-offset pitch frames", async () => {
  respond(async (request) => {
    expect(request.method).toBe("POST");
    expect(request.url).toBe("https://utantill.example/api/practice/singer");
    expect((await request.json()).take.frames).toEqual([
      [1, 2],
      [3, 4, 5],
    ]);
    return Response.json({ id: 42 }, { status: 201 });
  });
  const result = await savePractice({
    path: { singer: "singer" },
    body: {
      part: "S",
      seconds: 2,
      accuracy: 99,
      take: {
        recorded: true,
        segments: [],
        frames: [
          [1, 2],
          [3, 4, 5],
        ],
      },
    },
  });
  expect(result.data?.id).toBe(42);
});
