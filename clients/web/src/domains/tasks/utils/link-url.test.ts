import { describe, expect, test } from "bun:test";

import { isSafeLinkUrl } from "@/domains/tasks/utils/link-url";

describe("isSafeLinkUrl", () => {
  test("pages, mail and Cadet links open", () => {
    expect(isSafeLinkUrl("https://mail.google.com/mail/u/0/#inbox/abc")).toBe(
      true,
    );
    expect(isSafeLinkUrl("  HTTP://example.com")).toBe(true);
    expect(isSafeLinkUrl("mailto:someone@example.com")).toBe(true);
    expect(isSafeLinkUrl("cadet://conversation/123")).toBe(true);
  });

  test("scripts, data, files and other apps do not", () => {
    expect(isSafeLinkUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeLinkUrl(" JavaScript:alert(1)")).toBe(false);
    expect(isSafeLinkUrl("data:text/html,<script>1</script>")).toBe(false);
    expect(isSafeLinkUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeLinkUrl("shortcuts://run-shortcut?name=x")).toBe(false);
    expect(isSafeLinkUrl("//example.com")).toBe(false);
  });
});
