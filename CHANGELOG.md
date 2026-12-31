# Változások

## 1.2.0

- Az ugrás már nem fix 5,5 mp: a kiegészítő a reklám végére ugrik, így a hosszabb
  reklámspotok (pl. karácsonyi, Black Friday) is teljesen kimaradnak.
- A reklám felismerése a trigger utáni szöveghasonlóságon alapul (iPon, akció,
  ajánlat, rendelés stb.), nem kell szó szerint ugyanaz a reklámszöveg.
- Többmondatos és feliratok között széteső reklámok, valamint a tartalmi mondattal
  összevont reklámvég kezelése.
- A trigger felismerése tolerálja az ASR névhibáit (`Bálint`, `Barna`, `Balázs`,
  `Báró`, `Bár`, `Már`) és a hiányzó zárószót a blokk végén.
- Ha nem található hasonló reklám, tartalékként marad az 5,5 mp-es ugrás.
- A popup és a toast az aktuális ugrás hosszát mutatja.

## 1.1.1

- `browser_specific_settings.gecko.data_collection_permissions` hozzáadva
  (`required: ["none"]`), így az AMO elfogadja a feltöltést.
- A kiadott XPI mostantól **Mozilla által aláírt** (AMO self-distribution).
- Funkcionális változás nincs.

## 1.1.0

- A skip hossza **5 mp → 5,5 mp**.
- A popup badgeszám, a leírások és a toast szövege az új értéket mutatja.
- Az ikon a Súlytalan csatorna profilképe lett, skip jelöléssel.
- Magyar nyelvű telepítési és használati dokumentáció.

## 1.0.0

- Első kiadás: trigger-felismerés a Súlytalan csatornán, 5 mp-es ugrás, visszavonás,
  újraélesztés visszatekeréskor, popup kapcsoló.
