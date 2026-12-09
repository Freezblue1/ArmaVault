# Wikipedia import fixtures

Saved responses from the English Wikipedia, Wikidata and Wikimedia Commons APIs, replayed by the
tests (`FixtureWebFetcher`) and by the app's fixture mode (`ARMORY_WEB_FIXTURES`). `index.json`
maps each request URL to its file. Recorded 2026-12-09 with
`npx jiti scripts/record-wiki-fixtures.ts`.

Licences: Wikipedia text is CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/), by
the article contributors; Wikidata data is CC0; the picture file keeps the licence and author
named in its Commons metadata (in the imageinfo response).

Articles:
- “Tiger II” → Tiger II, revision 1389577926, Wikidata Q151950
- “King Tiger” → Tiger II, revision 1389577926, Wikidata Q151950
- “T-34” → T-34, revision 1389884545, Wikidata Q172233
- “Messerschmitt Bf 109” → Messerschmitt Bf 109, revision 1390080879, Wikidata Q155639
- “8.8 cm KwK 43” → 8.8 cm KwK 43, revision 1376172139, Wikidata Q2406923
- “Daimler-Benz DB 605” → Daimler-Benz DB 605, revision 1358725691, Wikidata Q1157613
- “Battle of Kursk” → Battle of Kursk, revision 1388549087, Wikidata Q130861
- “Tiger (disambiguation)” → Tiger (disambiguation), revision 1384096050, Wikidata Q224195
- “Zimmerit” → Zimmerit, revision 1353366814, Wikidata Q203669
- “No such article xyz”: no such article (recorded as missing)
