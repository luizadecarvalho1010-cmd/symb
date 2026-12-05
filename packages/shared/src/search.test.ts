import { describe, expect, it } from "vitest";
import { findMatches, foldText, parseSearch } from "./search";

describe("parseSearch", () => {
  it("palavras soltas: todas, com prefixo a partir de 3 letras", () => {
    expect(parseSearch("economia da Atenção").tsquery).toBe("'economia':* & 'da' & 'Atenção':*");
  });

  it("frase exata, exclusão e OU", () => {
    expect(parseSearch('"jardim lento" -substack foco ou atenção').tsquery).toBe(
      "('jardim' <-> 'lento') & !'substack':* & ('foco':* | 'atenção':*)",
    );
    expect(parseSearch("a OR b").tsquery).toBe("('a' | 'b')");
  });

  it("versão restrita aos campos principais (pesos A e B)", () => {
    expect(parseSearch('"jardim lento" foco -spam').tsqueryStrong).toBe(
      "('jardim':AB <-> 'lento':AB) & 'foco':*AB & !'spam':*",
    );
  });

  it("pontuação vira separador e não quebra a consulta", () => {
    expect(parseSearch("e-mail").tsquery).toBe("('e' <-> 'mail':*)");
    expect(parseSearch(`it's & | ! : * ( ) '"`).tsquery).toBe("('it' <-> 's')");
    expect(parseSearch("C++").tsquery).toBe("'C'");
  });

  it("sem termos positivos não há consulta", () => {
    expect(parseSearch("").tsquery).toBeNull();
    expect(parseSearch("   ---  ").tsquery).toBeNull();
    expect(parseSearch("-spam").tsquery).toBeNull();
    expect(parseSearch("ou").tsquery).toBeNull();
  });

  it("termos para destacar: sem acento, sem os excluídos, mais longos primeiro", () => {
    expect(parseSearch('Atenção "jardim lento" -spam').highlight).toEqual(["atencao", "jardim", "lento"]);
  });

  it("limita o tamanho", () => {
    const q = parseSearch(Array.from({ length: 100 }, (_, i) => `p${i}`).join(" "));
    expect(q.groups).toHaveLength(24);
  });
});

describe("findMatches", () => {
  it("acha sem acento e marca a palavra inteira", () => {
    const text = "A Atenção é rara. atenciosamente, desatento.";
    expect(findMatches(text, ["atenc"]).map(([a, b]) => text.slice(a, b))).toEqual(["Atenção", "atenciosamente"]);
  });

  it("junta intervalos sobrepostos", () => {
    expect(findMatches("jardim lento", ["jardim", "jard"])).toEqual([[0, 6]]);
  });

  it("foldText", () => {
    expect(foldText("Ação Straße Æsop")).toBe("acao strasse aesop");
  });
});
