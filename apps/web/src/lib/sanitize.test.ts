import { describe, expect, it } from "vitest";
import { sanitizeArticle } from "./sanitize";

describe("sanitizeArticle", () => {
  it("remove scripts, eventos e javascript:", () => {
    const out = sanitizeArticle(
      '<p onclick="x()">oi<script>alert(1)</script></p><a href="javascript:alert(1)">a</a><iframe src="https://x"></iframe>',
    );
    expect(out).not.toMatch(/script|onclick|javascript|iframe/);
    expect(out).toContain("<p>oi</p>");
  });

  it("abre links em nova aba e carrega imagens sob demanda", () => {
    const out = sanitizeArticle('<a href="https://a.com">a</a><img src="https://a.com/i.png" alt="x">');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
    expect(out).toContain('loading="lazy"');
  });
});
