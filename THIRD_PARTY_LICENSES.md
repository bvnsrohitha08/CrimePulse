# Third-Party Data & Software Licenses

CrimePulse uses the following third-party open data and open-source software components:

## 1. India Geographical State Boundaries (`frontend/src/data/indiaStates2011.json`)
- **Attribution:** *India State Boundaries (`datameet/maps`, `States/Admin2.shp`, commit `0fa9fd85`)* by **DataMeet India community** (`http://datameet.org/`).
- **Source URL:** https://github.com/datameet/maps/tree/0fa9fd85/States
- **License:** Creative Commons Attribution 4.0 International (**CC BY 4.0**) — https://creativecommons.org/licenses/by/4.0/
- **Modifications Made:**
  1. Converted ESRI Shapefile polygons (WGS84 / EPSG:4326) to lightweight Equirectangular SVG paths (`viewBox="0 0 600 667"`).
  2. Applied Douglas-Peucker polygon simplification (`0.055°` for states, `0.015°` for small Union Territories) for fast web rendering (~40 KB).
  3. Grouped `Andhra Pradesh` and `Telangana` polygons into a single pre-2014 undivided `Andhra Pradesh` region so historical NCRB 2001–2012 counts are displayed accurately without redistributing counts across post-2014 boundaries.
  4. Preserved undivided `Jammu & Kashmir` and separate `Dadra & Nagar Haveli` and `Daman & Diu` matching the 2001–2012 NCRB dataset.

## 2. Historical Crime Dataset (`ml-service/crime-prediction/data/crime_dataset_india.csv`)
- **Source:** National Crime Records Bureau (NCRB), Ministry of Home Affairs, Government of India — District-wise IPC Crimes (2001–2012 historical archive).
- **Use:** Academic research and historical crime analytics only.

## 3. Client-Side Report Export Libraries
- **jsPDF** (`^4.2.1`) — MIT License
- **jspdf-autotable** (`^5.0.9`) — MIT License
- **ExcelJS** (`^4.4.0`) — MIT License
