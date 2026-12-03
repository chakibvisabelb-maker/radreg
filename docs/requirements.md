# RadReg requirements (English translation of the project card)

Source: the Radiation Protection Department's project card (Arabic), translated December 2026.
The status column shows where RadReg stands today.

## Mission

> We monitor the entry of radiation-emitting devices, and of radiation-emitting sources, from the moment they enter
> the country until they leave service.
>
> **Slogan:** Protecting people, the public, workers and the environment from radiation hazards.
>
> Our work is built on monitoring, to protect people and workers from radiation hazards.

## Detailed objectives

| # | Objective | Status in RadReg |
| --- | --- | --- |
| 1 | A unified national register of radiation sources, facilities, workers and equipment, with a detailed inventory. Data can be entered manually, uploaded as files, or received through external integration (API). | Done for sources, generators, equipment, instruments, vehicles, facilities and workers; CSV dose import. Generic file/API intake for the inventory not yet |
| 2 | Automate the full licensing and permit lifecycle: notification, application, evaluation and issuance. Support all licence actions: issue, renewal, amendment, withdrawal. | Done: application → review → issue (four-eyes), renewal, amendment, withdrawal, suspension, cancellation; renewals supersede the old licence with no gap |
| 3 | A periodic inspection programme based on practice and risk. Inspections use electronic checklists linked to the inventory and licences, record results and track corrective actions. | Done: risk-based programme (category + practice), electronic checklists that raise findings, corrective-action tracking |
| 4 | Enforcement actions (notices/warnings, licence suspension or cancellation, facility closure) linked to the inventory, licences and inspections. | Done, including facility closure, link to the licence concerned, and referral to the Ministry of Justice (simulated) |
| 5 | Record and follow up radiological events (incidents), and communicate with the IAEA database (ITDB) when needed. | Done: event register with ITDB flag/reference; ITDB receive-only connector (simulated) |
| 6 | Build the national register of occupational doses for radiation workers. | Done: workers, dose records, annual/5-year limits and investigation level, CSV import/export, NDR send/receive (simulated) |
| 7 | Calculate activity and classify sources automatically and manually by category and security level, with related alerts. | Done: automatic category with justified manual override, security level A/B/C, alerts (lost/stolen, unlicensed Cat 1–3, expiry, calibration, doses, overdue inspections, events) |
| 8 | Reports and statistics following templates defined by management. | Partial: 9 ready-made reports with CSV (Excel) export and print-to-PDF. No report designer |
| 9 | Interoperability and integration with national platforms: Tawtheeq/NAS authentication, GDX, Commercial Registry, Customs, Interior, Justice. | Simulated connectors for CR, Customs, MOI, MOJ, NDR, ITDB; NAS/LDAP settings stored. Live GDX/GOVNET connections need production access |
| 10 | Digitally authenticate documents and certificates, verifiable by QR code. | Done: PDF certificate with QR code and a public verification page. Not yet cryptographically signed |
| 11 | A comprehensive cybersecurity framework (NIST, OWASP, NIA) with strict identity and access management and data encryption. | Foundations: server-side roles, hashed passwords, append-only audit. No MFA or encryption at rest |
| 12 | AI as an assistive service: detecting abnormal patterns and supporting decisions, with the final decision always made by a person. | Not started |
| 13 | Responsive interfaces and mobile apps (Android and iOS) for field inspectors. | Responsive web (works on phones and tablets). No native apps yet |
| — | **Advanced admin control panel:** | |
| | Roles management: create custom roles that define data permissions, functions and system security. | Done: custom roles with a permission matrix |
| | Users management: create users and assign them roles. | Done |
| | File upload configuration: allowed file types (PDF, DOCX, JPG) and maximum size. | Done: admin sets allowed types and maximum size; content is checked against the type |
| 14 | **Extensibility:** tools to create new screens, forms and entities to add other kinds of inventory or regulatory process without changing core code. | Not started |
| | **Reports and statistics:** build data views, filters, reports and statistics with a template-based report designer, without writing queries. | Not started |
| | **Workflow and notifications:** create custom workflows, standalone or linked to other workflows; a notification control panel; email alerts; ready-made action buttons (amend, withdraw, renew, cancel) on any process. | Fixed authorization workflow only |

## System components

| Component | Short description |
| --- | --- |
| National source register | Detailed inventory of sources (sealed and unsealed), generators, equipment, measuring instruments and vehicles |
| Regulatory operations | Licensing, inspection, enforcement, radiological events and the dose register |
| Workflow engine | Flexible, linkable, customisable workflows, with ready-made action buttons (amend, withdraw, renew, cancel) |
| Management dashboards | Dashboards for inventory, operations and reports. Role, user and permission management, customised to management's needs |
| Integration and interoperability | Tawtheeq/NAS, GDX, Commercial Registry, Customs, Interior, Justice, and APIs |
| Security and hosting | Cybersecurity to national and international standards, cloud hosting on Microsoft Azure |
| Artificial intelligence | An isolated service for analysis, violation detection and decision support |
| Mobile apps | Android and iOS, with QR scanning and field work |

## Interoperability map

All connections pass through a GOVNET integration layer and are two-way as required, except the IAEA link, which is optional and receive-only.

| Party | Nature of the connection | Protocol (from diagram) |
| --- | --- | --- |
| National Dose Registry (NDR) | Two-way. The system sends occupational dose data to the national dose registry and receives data from it, so each worker's occupational exposure record is complete | Bidirectional dose data exchange |
| IAEA (ITDB) | Optional. Receive information from the IAEA; no data is sent to it | Receive only |
| Tawtheeq / NAS (authentication and single sign-on) | Unified login and authentication with the national ID | OIDC |
| Government Data Exchange (GDX / GOVNET) | Data exchange between government entities over the government network | SOAP / REST |
| Commercial Registry (MOCI – CR) | Automatic verification of facility data | CR lookup |
| Customs | Import and export | Two-way |
| Ministry of Interior (MOI) | Security, and loss and theft of sources | Two-way |
| Ministry of Justice (MOJ) | Legal proceedings | Two-way |
| Active Directory / LDAP | Central identity and user management | SSO |

## Interface language

The interface is available in English and Arabic (right-to-left), switchable from the sidebar, login page and verification page. User-entered data (names, descriptions, references) is never translated.
