# Live WorldBuilder V6.1 Fixtures (`atlas` & `tilted-river`)

- **Source Branch / Commit:** `codex/worldbuilder-v6.1` (`1154a9f`)
- **World Descriptors:** `worldbuilder/examples/river.json` (`master_seed: "atlas"`, `22.5595334° N, -48.4234342° E`) and `worldbuilder/examples/tilted-river.json` (`orbit.axial_tilt_deg: 75`)
- **Global Grid:** `k=8` drainage mesh (`655,362` nodes, `152,471` land, `2,045` salt basins, `radius_km = 6388.8`)
- **Binary Window Format (`WBLW01\0\0`):** 48-byte LE header (`magic[8], w:u32, h:u32, cell_m:f32, lat:f32, lon:f32, temp_c:f32, seasonal_range_c:f32, rain_mm:f32, ash:f32, province:u32`) + `w × h` records of 52 bytes (`v[0..10]: f32, height: f32, rock: u8, weights: [u8; 4], flags: u8, pad: [u8; 2]`).

| File | Bytes | Contents | Window / Source | SHA-256 |
|---|---:|---|---|---|
| `atlas_planet_land.csv` | `198,888` | `2,007` strided `k=8` land nodes (`z > 0`) | Global `atlas` planet | `cc2f4a0f2158080909572d60a0312aa5cea02e76f7515518b62678f28be4feea` |
| `atlas_planet_reaches.csv` | `55,748` | `1,000` sampled `k=8` river reaches (`300` headwater, `300` mid, `400` delta) | From `114,792` hw / `5,109` mid / `5,276` delta (`q >= 5`) | `56f78c3ac07921b499bbd5cbb479065800db70664d323308e444099b119a1838` |
| `atlas_river_local.bin` | `213,040` | Stage 5 `64 × 64` local window (`1000 × 1000 m`) | `(22.55953, -48.42343)`, `16.05 °C`, `sr=11.55 °C`, `5067.1 mm/yr` | `ad8f343d563a283cec4b00f07021eaf745479fb78fb6ca12ea8c51766811921a` |
| `atlas_regional_ridge.bin` | `213,040` | Stage 3 `64 × 64` regional divide (`32 × 32 km @ 500 m`) | `(-22.53640, -84.88720)`, elev `1065.6..1712.2 m` (`646.5 m` relief) | `d9684b4b6abf7d8cd43e36d2e98108fb2ad48b67d98588cafb68f1c978a4bd0d` |
| `tilted_river_local.bin` | `53,296` | Stage 5 `32 × 32` `75°`-tilt window (`1000 × 1000 m`) | `(22.55953, -48.42343)`, `4.37 °C`, `sr=28.08 °C`, `3532.8 mm/yr` | `941f71b94210e2dda88e3e7eb0533431687c5c4028f9d97a444850a3a418e5dd` |
