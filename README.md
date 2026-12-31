# BálnaSkip – Súlytalan reklámskip

Firefox/Waterfox kiegészítő, amely a **Súlytalan** csatorna videóinak elején felismeri a
„Bálna, te súlytalan …” trigger mondatot, majd **a reklám végére ugrik** (a reklám
hosszától függően általában 5–9 másodpercet).

A kiegészítő csak a `https://www.youtube.com/@sulytalanbalna` csatorna videóin aktív.

**Letöltés:** [a legfrissebb kiadás a Releases oldalon](https://github.com/Nandor116/balnaskip/releases/latest).

## Mit tud?

- A videó első **5 percében** keresi a trigger mondatot a magyar feliratban.
- Tolerálja az automatikus beszédfelismerés tipikus hibáit: `Bálla`, `Bál`, `Bála`,
  `sújtalan`, valamint a név elhallását (`Bálint`, `Barna`, `Balázs`, `Báró`, `Bár`, `Már`).
- A trigger után **a reklám végére ugrik**, így a rövidebb (5,5 mp-es) és a hosszabb
  (pl. karácsonyi vagy Black Friday) reklámspotok is teljesen kimaradnak.
- A reklám felismerése a megszokott helyen, a trigger után történik, és a szöveg
  hasonlóságára épül (iPon, akció, ajánlat, rendelés stb.), ezért egy új reklámváltozat
  akkor is működik, ha nem szó szerint ugyanaz hangzik el. Ha nem ismer fel reklámot,
  tartaléként a régi **5,5 mp**-es ugrást használja.
- **Visszavonás** a képernyőn megjelenő toastból vagy a popupból.
- Ha visszatekérsz a trigger elé, a figyelés **újra aktiválódik**.
- Kezeli a YouTube SPA-navigációját, a reklám alatti időszakot és az újraindított videóelemet.
- Nem módosítja a YouTube felületét, és nem gyűjt adatot.

## Telepítés

1. Töltsd le a legfrissebb `.xpi` fájlt a repository **Releases** oldaláról.
2. Nyisd meg az `about:addons` oldalt.
3. Kattints a fogaskerék ikonra → **Install Add-on From File…** (Kiegészítő telepítése fájlból).
4. Válaszd ki a letöltött `.xpi` fájlt.

### Kitűzés a toolbarra

- Jobb klikk a BálnaSkip ikonjára → **Pin to Toolbar** / **Rögzítés az eszköztárhoz**.
- Vagy: jobb klikk a toolbarra → **Customize Toolbar…**, és húzd az ikont a kívánt helyre.

### Aláírás

Az új kiadások automatikusan, **aláíratlan** XPI-vel kerülnek fel a Releases oldalra
(a manifest verziójának növelésekor a GitHub Actions buildeli és publikálja a
csomagot). Az AMO-s aláírás utólag történik: amikor elkészül, a kiadáshoz csatolt
XPI-t le kell cserélni az aláírt változatra.

Az aláírt XPI **Mozilla által aláírt** (AMO, self-distribution), így a sima Firefox
Release-ben is telepíthető, és nem kell az `xpinstall.signatures.required`
beállítással bajlódni. Az aláírt fájl a `META-INF/` aláírást is tartalmazza, ezért
**utólag nem szabad módosítani** – minden változtatás érvényteleníti az aláírást.
Új verzióhoz új feltöltés és új aláírás kell.

Amíg a kiadás csak aláíratlan XPI-t tartalmaz, Waterfox / Firefox Developer Edition /
Nightly alatt `xpinstall.signatures.required = false` szükséges, vagy az
`about:debugging#/runtime/this-firefox` oldali ideiglenes betöltés. Fejlesztői
buildhez szintén ez a két lehetőség van.

## Használat

1. Nyiss meg egy videót a Súlytalan csatornáról.
2. A popup állapota mutatja, hogy éppen figyel-e:
   - **Figyelem a trigger mondatot** – megtalálta a triggeret, várja a pillanatot.
   - **Reklám átugorva** – megtörtént az ugrás; itt jelenik meg a **Vissza a reklámhoz** gomb.
   - **Nem a Súlytalan csatorna** – ezen a videón nem aktív.
   - **Nincs magyar felirat** – a trigger felismeréséhez magyar felirat kell.
3. Ugrás után a képernyő alján megjelenő toaston is van **Visszavonás** gomb.
4. Ha a reklámot mégis látni szeretnéd, kattints a visszavonásra, vagy tekerj vissza a
   trigger elé; ekkor a kiegészítő újra figyelni kezd.
5. A popup **Automatikus ugrás** kapcsolójával az egész funkció kikapcsolható.

## Hogyan működik?

A kiegészítő a YouTube magyar feliratát olvassa ki a videó oldaláról:

- elsődleges forrás: a `timedtext` felirat;
- tartalék: a YouTube „Átirat” panelje (`youtubei/v1/get_panel`).

A felirat kérését a content script végzi ugyanarról a YouTube-originről, mert a
kiegészítő saját originjéről a YouTube `403`-at ad. A háttérlap csak a beállítások
inicializálásáért felel; a felismerés, az ugrás és a visszavonás állapota a content
scriptben marad, így a popup bezárása nem szakítja meg a működést.

Az ugrás célidejét a feliratból számolja: a trigger után megkeresi a reklámszerű
mondatokat (márkanév vagy több akciós/webshopos kifejezés együtt), és a reklám utolsó
mondatának végére tesz. A reklám mondatai több feliratblokkra is széteshetnek, vagy
a felirat a reklám végét a következő tartalmi mondattal egy blokkba vonhatja össze –
ezeket a mondathatárok és a szöveghosszból becsült időpont kezeli.

## Korlátok

- Magyar felirat (vagy átirat) nélkül nem tudja felismerni a triggeret.
- Ha a YouTube PO-token védelmet kér, vagy üres feliratot ad, a kiegészítő hibát jelez.
- Nem általános reklámblokkoló: kizárólag a trigger után következő, hasonló
  reklámspotokra reagál.
- A trigger csak az első 5 percben keresendő; későbbi előfordulásokat nem kezel.
- Ha a videó a trigger után indul, az ugrás kimarad („A trigger már elhangzott”).
- Ha a reklám szövege annyira más, hogy a hasonlósági felismerés nem találja meg, a
  tartalék **5,5 mp**-es ugrás marad; ilyenkor a visszatekeréssel lehet újra aktiválni
  a figyelést.

## Kompatibilitás

- Waterfox 153.5.0 és 153.6.0 alatt tesztelve.
- Firefox 157.0.1 alatt tesztelve.
- uBlock Origin és SponsorBlock mellett is működik. A SponsorBlock ugyanazt a
  szegmenst a saját adatbázisából szintén átugorhatja; a két kiegészítő nem ütközik,
  legfeljebb a SponsorBlock még tovább teker a szegmens végére.

## Ikon

Az ikon a **Súlytalan** csatorna profilképe, a skip jelet tartalmazó jelöléssel.
A profilképre vonatkozó jogok a csatornát illetik.

## Fejlesztés

### Build-beállítások (env fájl)

A build nem tartalmaz beégetett helyi útvonalat. A saját géped útvonalait egy
helyi env fájlban add meg:

```powershell
# Windows
copy balnaskip.env.example balnaskip.env

# macOS / Linux
cp balnaskip.env.example balnaskip.env
```

Ezután szerkeszd a `balnaskip.env` fájlt:

| Változó | Jelentés |
| --- | --- |
| `BALNASKIP_EXTENSION_DIR` | a `manifest.json`-t tartalmazó mappa útvonala |
| `BALNASKIP_DIST_DIR` | a kész `.xpi` célmappája |

- A `balnaskip.env` **nincs verziókövetve** (szerepel a `.gitignore`-ban); csak a
  `balnaskip.env.example` sablon kerül fel a repóba.
- A relatív útvonalak a repository gyökeréhez képest értendők.
- A folyamatkörnyezetben beállított `BALNASKIP_EXTENSION_DIR` /
  `BALNASKIP_DIST_DIR` változók felülírják a fájlban lévő értékeket (CI-hez).
- Ha a fájl hiányzik, a build a repón belüli `extension/` és `dist/` mappát
  használja, így friss clone-nal is működik.

### Build

```powershell
# Egységtesztek
node tests/core.test.js

# XPI újraépítése (a manifest verziószámából nevezi el a fájlt)
python tools/build_xpi.py

# Másik env fájllal
python tools/build_xpi.py --env masik.env
```

A kész csomag neve `balnaskip-<verzió>.xpi` (a `short_name`-ből képzett ASCII
slug + a manifest verziószáma). A `dist/` nincs verziókövetve; a kiadott XPI a
Releases oldalon érhető el.

Új kiadás: emeld a verziót az `extension/manifest.json` fájlban, írd le a
változásokat a `CHANGELOG.md` megfelelő `## <verzió>` szakaszában, majd pushold a
`main` ágra. A `.github/workflows/release.yml` ezután buildeli a
`balnaskip-<verzió>.xpi` fájlt, és ha még nincs `v<verzió>` kiadás, létrehozza azt
aláíratlan XPI-vel. A már létező kiadást nem írja felül.

## Adatvédelem

A kiegészítő nem küld adatot külső szerverre, nem használ analitikát, és nem tárol
személyes adatot. A beállítás (`enabled`) a böngésző helyi tárhelyén marad.

A manifestben ez explicit módon is szerepel:

```json
"data_collection_permissions": {
  "required": ["none"]
}
```

Ez a Firefox beépített adatgyűjtési hozzájárulási rendszerének jelzése: a kiegészítő
nem gyűjt és nem továbbít adatot.

## Verzió

- **1.2.0** – a skip a reklám végére ugrik; új reklámspotok (karácsonyi, Black Friday)
  felismerése szöveghasonlósággal; jobb ASR-tűrés a trigger nevénél.
- **1.1.1** – AMO-kompatibilis manifest: `data_collection_permissions` mező hozzáadva.
- **1.1.0** – a skip hossza 5 mp-ről 5,5 mp-re nőtt; a popup és a toast szövege frissült.
- **1.0.0** – első kiadás.
