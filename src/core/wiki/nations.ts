import { foldText } from '../text';

/**
 * Names Wikipedia and Wikidata give countries ("Nazi Germany", "Empire of Japan") that mean one of the
 * built-in Nations items, by item key. Used only when the list has no item or alias of that name, so an
 * owner's own items and aliases always win. Names that could mean two items are left out.
 */
const NAMES: Record<string, string[]> = {
  de: ['German Empire', 'Weimar Republic', 'Federal Republic of Germany'],
  de_1933: ['Nazi Germany', 'German Reich', 'Greater German Reich', 'Third Reich', 'Germany (1933–1945)'],
  de_west: ['West Germany (1949–1990)'],
  de_east: ['German Democratic Republic', 'GDR'],
  su: ['USSR', 'Union of Soviet Socialist Republics', 'Soviet'],
  ru: ['Russian Federation'],
  us: ['United States of America', 'USA', 'US'],
  gb: ['UK', 'Great Britain', 'United Kingdom of Great Britain and Ireland'],
  fr: ['French Third Republic', 'French Fourth Republic', 'French Fifth Republic', 'Vichy France'],
  it: ['Kingdom of Italy', 'Fascist Italy', 'Italian Social Republic'],
  jp: ['Empire of Japan', 'Japanese Empire'],
  cn: ["People's Republic of China", 'PRC'],
  cs: ['First Czechoslovak Republic', 'Czechoslovak Socialist Republic', 'Czechoslovak Republic'],
  pl: ['Second Polish Republic', "Polish People's Republic"],
  hu: ['Kingdom of Hungary', "Hungarian People's Republic"],
  ro: ['Kingdom of Romania', "Socialist Republic of Romania"],
  yu: ['Kingdom of Yugoslavia', 'Socialist Federal Republic of Yugoslavia', 'SFR Yugoslavia'],
  kr: ['Republic of Korea'],
  kp: ["Democratic People's Republic of Korea", 'DPRK'],
  se: ['Kingdom of Sweden'],
  nl: ['Kingdom of the Netherlands'],
  be: ['Kingdom of Belgium'],
  no: ['Kingdom of Norway'],
  dk: ['Kingdom of Denmark'],
  gr: ['Kingdom of Greece'],
  es: ['Francoist Spain', 'Spanish State'],
  eg: ['Kingdom of Egypt'],
  iq: ['Kingdom of Iraq'],
  ir: ['Imperial State of Iran', 'Pahlavi Iran'],
};

const BY_NAME = new Map(Object.entries(NAMES).flatMap(([key, names]) => names.map((n) => [foldText(n), key] as const)));

/** The built-in Nations item key a country name stands for, or null. */
export function nationKeyFor(name: string): string | null {
  return BY_NAME.get(foldText(name)) ?? null;
}
