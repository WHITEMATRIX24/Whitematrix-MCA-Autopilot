> Historical baseline. See [the AOC-4 pilot guide](AOC4_PILOT.md) for the active workflow and limitations.

# MCA filing coverage

Registry snapshot `mca-v3-2026.12.1`. The source links in the app inventory point to the relevant published MCA list or FAQ. The catalog contains references from the 2022 Set 1, 2023 Set 2 and 2025 Lot 3 releases, plus selected incorporation, charge and LLP services. A catalog entry does not establish that a form is applicable to a given company, event or year.

| Form or group | Form registered | Extraction implemented | Validation implemented | Autofill mapped | Mock-tested | Live MCA verified |
|---|---|---|---|---|---|---|
| DIR-12 `2026.1` | Yes | Pilot director fields | Pilot scalar fields | Local fixture | Yes | No |
| AOC-4 `v3-2025.07` | Yes | Selected source fields | Selected fields, dates and AGM conditions | No | Schema and isolated API | No |
| MGT-7 `v3-2025.07` | Yes | Selected source fields | Selected fields, classification, capital and revision conditions | No | Schema and isolated API | No |
| MGT-7A `v3-2025.07` | Yes | Selected source fields | Selected fields, classification, capital and revision conditions | No | Schema and isolated API | No |
| Other company entries | Directory only | No profile | No profile | No | No | No |
| LLP entries | Separate directory | No profile | No profile | No | No | No |

The three annual profiles use the July 2025 kit identifier. The December 2026 review update adds ADT-1 references, auditor count and board approval for AOC-4, and meeting counts and date lists for annual returns. Data from explicitly labelled documents enters CA review. Dates and counts are reconciled within a reporting period. Attendance, complete auditor rows, portal-generated details, Excel imports, attachments, eligibility and SRN status still require manual verification. No annual DOM selectors have been verified.

The [company directory](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) migration notice supports adding MGT-6 and IEPF-1, 1A, 2 and 4. The [LLP directory](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) includes 20 filing services and a separate Form 24 letter viewer. The viewer is excluded. Conversion forms 17 and 18 are linked from [FiLLiP](https://www.mca.gov.in/content/dam/mca-aem-forms/instructionkits/Instruction%20Kit_Form%20FiLLiP.pdf#page=4). Full reconciliation of the company directory remains open. The [2026 annual filing circular](https://www.mca.gov.in/bin/ebook/dms/getdocument?doc=Njk5ODUwMzkx&docCategory=Circulars&type=open) confirms the three annual form names. It does not establish field-level compatibility.

Use the selected financial year for new uploads. Previously stored annual profiles remain readable with their existing versions. To load the latest existing review, leave the year blank. The extension uses a freshly fetched approval snapshot for the local DIR-12 test form and checks the CIN already entered on the form. For live forms, copy the reviewed values and complete linked forms, official offline templates, XBRL validation, attachments, declarations, CAPTCHA, OTP, DSC and submission manually.

## Official sources

- [2023 Set 2 MCA migration FAQ](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf)
- [2025 Lot 3 MCA migration FAQ and linked filing matrix](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open)
- [AOC-4 instruction kit](https://www.mca.gov.in/content/dam/mca/mca-forms-instruction-kit/Instruction%20Kit_AOC-4.pdf)
- [MGT-7 instruction kit](https://www.mca.gov.in/content/dam/mca/mca-forms-instruction-kit/Instruction%20Kit_MGT-7.pdf)
- [MCA MGT-7 and MGT-7A FAQ](https://www.mca.gov.in/content/mca/global/en/help-faq/annual-filing/mgt-7-and-mgt-7a.html)
- [LLP e-filing directory](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html)

## Per-form coverage

Registry `mca-v3-2026.12.1`. Counts describe supported review fields only. Mock results refer to isolated tests, never a live portal session. Directory entries are references and may include historical services.

Regenerate after building schemas and running the suites with `node scripts/filing-coverage.mjs`.

| Entity | Registered form and source | Profile version | Extraction | Validation | Autofill mapped | Mock-tested | Live MCA verified |
|---|---|---|---|---|---|---|---|
| company | [CHG-1](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [CHG-4](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [CHG-6](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [CHG-8](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [CHG-9](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [DIR-3 KYC](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [DIR-3 KYC Web](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [DPT-3](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [DPT-4](https://www.mca.gov.in/content/dam/mca/pdf/WebinarPresentationofMCA21V3LoginRegistrationandCompanyGoLive.pdf#page=23) | Directory only | No | No | No | No | No |
| company | [DIR-12](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | 2026.1 | Pilot | Partial | Local fixture only | Local DOM and API | No |
| company | [DIR-11](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-3C](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-5](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-6](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-12](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-18](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-20](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-20A](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-22](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-23](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-24](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-27](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-28](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-4](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [INC-6](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MGT-14](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MR-1](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MR-2](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [NDH-4](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [PAS-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [SH-7](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [SH-11](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [SH-8](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [SH-9](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [NDH-1](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [NDH-2](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [NDH-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [GNL-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [PAS-6](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MGT-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [PAS-2](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-9](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [DIR-10](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [AOC-5](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [FC-1](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [FC-2](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [FC-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [FC-4](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [GNL-2](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [GNL-4](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MSC-1](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MSC-3](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [MSC-4](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [RD-1](https://www.mca.gov.in/content/dam/mca/pdf/46-forms-FAQs_07-Feb-2022.pdf) | Directory only | No | No | No | No | No |
| company | [AOC-4](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | v3-2025.07 | Partial (32 review fields) | Partial | No | Labels, schema, API, write blocking | No |
| company | [Auditor Report (Consolidated)](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [Auditor Report (Standalone)](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [Board Report Extract](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-2](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-4 NBFC (Ind AS)](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-4 CFS NBFC (Ind AS)](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-4 CFS](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [CSR-2](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [AOC-4 XBRL](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [MGT-7](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | v3-2025.07 | Partial (28 review fields) | Partial | No | Labels, schema, API, write blocking | No |
| company | [MGT-7A](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | v3-2025.07 | Partial (26 review fields) | Partial | No | Labels, schema, API, write blocking | No |
| company | [MGT-15](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [ADT-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [ADT-2](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [ADT-3](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [ADT-4](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [GNL-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [INC-22A](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [CSR-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [CRA-2](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [CRA-4](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [CRL-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [LEAP-1](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [Complaint form](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23C](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23D](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23B](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [I-XBRL](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [A-XBRL](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [20B](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [21A](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23AC](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23ACA](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23AC-XBRL](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [23ACA-XBRL](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [66](https://www.mca.gov.in/bin/dms/getdocument?mds=obd2Sfxdh0Lui3yMybiT7A%253D%253D&type=open) | Directory only | No | No | No | No | No |
| company | [SPICe+ Part A](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [SPICe+ Part B](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [AGILE-PRO-S](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [INC-33](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [INC-34](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [INC-9](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [INC-13](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [INC-31](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [URC-1](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [RUN](https://www.mca.gov.in/content/mca/global/en/help-faq/faqs/company-services/incorporation.html) | Directory only | No | No | No | No | No |
| company | [BEN-2](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [MGT-6](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-1](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-1A](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-2](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-4](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [MSME-1](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [STK-2](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-5](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [IEPF-5 EVR](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| company | [ADJ](https://www.mca.gov.in/content/mca/global/en/mca/e-filing/company-forms-download.html) | Directory only | No | No | No | No | No |
| llp | [RUN-LLP](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [FiLLiP](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 3](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 4](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 5](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 8](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 11](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 12](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 15](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 22](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 23](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 24](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 25](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 27](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 28](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 31](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 32](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP BEN 2](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 4D](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP-ADJ](https://www.mca.gov.in/content/mca/global/en/mca/llp-e-filling.html) | Directory only | No | No | No | No | No |
| llp | [LLP Form 17](https://www.mca.gov.in/content/dam/mca-aem-forms/instructionkits/Instruction%20Kit_Form%20FiLLiP.pdf#page=4) | Directory only | No | No | No | No | No |
| llp | [LLP Form 18](https://www.mca.gov.in/content/dam/mca-aem-forms/instructionkits/Instruction%20Kit_Form%20FiLLiP.pdf#page=4) | Directory only | No | No | No | No | No |
