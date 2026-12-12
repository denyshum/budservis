import type { Building } from "./domain";

const tokenize = (s: string) =>
  s
    .toLocaleLowerCase("uk-UA")
    .replace(/['’ʼ]/g, "")
    .split(/[^а-яіїєґa-z0-9]+/u)
    .filter(Boolean);
export function suggestions(buildings: Building[], value: string) {
  const terms = tokenize(value).filter(
    (t) => !["вул", "вулиця", "пров", "провулок", "буд", "будинок"].includes(t),
  );
  if (!terms.length) return [];
  return buildings
    .filter(({ address }) => {
      const parts = tokenize(address);
      return terms.every((t) => parts.some((p) => (/^\d/.test(t) ? p.startsWith(t) : p.includes(t))));
    })
    .sort(
      (a, b) =>
        Number(tokenize(b.address).includes(terms.at(-1)!)) -
        Number(tokenize(a.address).includes(terms.at(-1)!)),
    )
    .slice(0, 8);
}
