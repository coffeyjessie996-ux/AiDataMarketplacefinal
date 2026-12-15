# Project EVERYTHING — Global Opportunity Intelligence

## Purpose
Expand Opportunity Scout beyond a U.S.-only discovery lens. The first increment adds World Bank-financed procurement notices from borrower countries and classifies opportunities across multiple industry verticals.

## Current source coverage
- **SAM.gov** — U.S. federal solicitation notices (separately configured collector).
- **Grants.gov** — U.S. federal grant notices; grants remain separate from paid service procurement.
- **World Bank Procurement Notices Search API** — public notices for World Bank-financed projects across borrower countries and regions.

The World Bank's Procurement Notices dataset is classified Public and licensed under CC BY 4.0. The source-rights register approves scoped commercial reuse of normalized notice fields from this exact dataset, subject to the World Bank Dataset Terms. Attribution is retained in each stored record. Exclude raw `notice_text` HTML, linked tender documents, attachments, third-party content, and contact details. Review the dataset record and current terms before each release:
https://datacatalog.worldbank.org/search/dataset/0037795/world-bank-procurement-notices

Official API used:
https://search.worldbank.org/api/v2/procnotices

## Daily sequence
1. 01:30 UTC — fetch up to 100 World Bank notices and upsert them into `SupplierResearchRecord` under `worldbank_procurement`.
2. 02:15 UTC — existing Opportunity Scout snapshot normalizes the saved SAM.gov, Grants.gov and World Bank records into dated internal research observations.

## Normalized evidence
Each World Bank notice preserves an identifier, title, country, implementing agency/buyer where supplied, notice type, publication date (`noticedate`), tender deadline date (`submission_deadline_date`) and time (`submission_deadline_time`) where supplied, project/category context, official source URL and retrieval timestamp. The separate `submission_date` field mirrors the record's submission/publication timestamp and is not treated as the tender deadline. Missing values remain explicit rather than being invented. Contract award notices are not assigned a future tender deadline. The collector deliberately excludes the API's raw `notice_text` HTML because it can contain bidder names, addresses, contract prices, and other third-party content.

## Industry lenses
The classifier includes construction/infrastructure, energy/utilities, agriculture/food systems, healthcare/life sciences, transport/logistics, digital/data/technology, education/workforce, and manufacturing/industrial supply, alongside research, spreadsheet/operations, administrative, data engineering, grants and procurement themes.

## Qualification boundaries
- A World Bank-financed notice is classified as government procurement, not a private-sector buyer inquiry.
- Grants remain funding opportunities, not purchase orders.
- Employee job listings and individual contractor roles are not treated as B2B marketplace buyer demand.
- Awards and contract notices already awarded are not open bid opportunities.
- Listing persistence is not proof of repeat buyer demand, a win, revenue or profit.
- Eligibility, registration, insurance, local delivery capacity, current deadline, scope, pricing and payment terms require human verification.

## Safety and cost
The collector uses the public API and existing database tables. It does not require a paid data vendor, create leads automatically, contact buyers, submit applications/bids, publish products, change prices, activate billing, or move money. Production activation requires the PR to pass CI and be separately approved for merge/deployment.

## Planned global expansion
Additional source adapters should be added only after confirming each official interface, access requirements, update cadence, terms/licence and data fields. Candidate sources include EU TED, UK Contracts Finder, CanadaBuys, New Zealand GETS, Brazil PNCP, UN/UNDP and other national procurement portals. Coverage must be reported source-by-source; do not claim complete worldwide coverage.
