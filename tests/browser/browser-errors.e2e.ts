import { expect, test } from "@playwright/test";

test("a guest's unexpected exception reaches the app as a cookie-free sanitized report", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([{ name: "test_private", value: "not-a-report-field", url: baseURL! }]);
  await page.goto("/library");
  await expect(page.getByText("Ode to Joy")).toBeVisible();

  const received = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/browser-errors");
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent("error", { error: new TypeError("Failed to fetch") }));
    window.dispatchEvent(
      new ErrorEvent("error", {
        error: new ReferenceError("test private message"),
        filename: location.origin + "/assets/test-build.js",
        lineno: 12,
        colno: 34,
      }),
    );
  });
  const response = await received;
  expect(response.status()).toBe(204);
  const request = response.request();
  expect(request.method()).toBe("POST");
  expect(request.postDataJSON()).toEqual({ kind: "ReferenceError", asset: expect.any(Number), line: 12, column: 34 });
  expect(await request.headerValue("cookie")).toBeNull();
});
