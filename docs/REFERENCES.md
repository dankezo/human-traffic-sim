# References

Research date 2026-12-14. License noted where it constrains reuse in a
future MIT public repo. Our rule regardless: code 100% ourselves, external
repos are mechanism references and cross-checks only.

## Agent / society simulation

- MiroFish - https://github.com/666ghj/MiroFish - AGPL-3.0. Secondary code
  analysis: https://hokai.io/guides/what-is-mirofish
- BettaFish (same author) - license unverified, do not rely.
  https://www.urhoba.net/en/post/bettafish-multi-agent-public-opinion-analysis
- CAMEL-AI OASIS - https://github.com/camel-ai/oasis - Apache-2.0.
  Paper: https://arxiv.org/abs/2411.11581 ,
  https://arxiv.org/html/2411.11581v1
- CMU SEI GHOSTS - https://github.com/cmu-sei/GHOSTS - MIT-style CMU
  license, Distribution Statement A. Browser handler docs:
  https://cmu-sei.github.io/GHOSTS/core/handlers/browser/ ; Animator:
  https://cmu-sei.github.io/GHOSTS/animator/jobs/
- Nemotron-Personas USA - https://huggingface.co/datasets/nvidia/Nemotron-Personas-USA
  - CC BY 4.0 (check per variant). Vietnam:
  https://fpt.ai/blogs/introducing-nemotron-personas-vietnam-dataset-sovereign-ai-grounded-in-vietnamese-reality/
- PersonaHub - https://arxiv.org/abs/2406.20094 - dataset CC BY-NC-SA-4.0,
  research only. https://huggingface.co/datasets/proj-persona/PersonaHub

## Motor behavior theory and repos

- MacKenzie et al. 1991, Fitts mouse pointing - http://www.yorku.ca/mack/CHI91.html
- Sigma-lognormal / Plamondon: https://pmc.ncbi.nlm.nih.gov/articles/PMC3867641/ ,
  https://luis.leiva.name/web/docs/papers/slm-icprai2018-preprint.pdf ,
  https://icosys.ch/wp-content/papercite-data/pdf/fischer20modeling.pdf
- Signal-dependent noise, Harris-Wolpert 1998 - https://pubmed.ncbi.nlm.nih.gov/9723616/
- Tremor - https://www.mdpi.com/1424-8220/11/3/3020
- Dhakal, Feit, Kristensson, Oulasvirta, CHI 2018, 136M keystrokes -
  https://userinterfaces.aalto.fi/136Mkeystrokes/ - research/noncommercial.
- ghost-cursor - https://github.com/Xetera/ghost-cursor - MIT.
- SigmaDrift - https://ckoi.dev/blog/sigmadrift-windmouses-successor/ - no
  declared license found; learn mechanisms only.
- nothingtoseehere - https://github.com/super-44/nothingtoseehere - Apache-2.0.
- human-kinematics - https://schreinercontentsystems.com/knowledge/neuromotor-pointer-physics
  - PolyForm Noncommercial 1.0.0.
- behavioral-playwright - https://pypi.org/project/behavioral-playwright/ - MIT.

## Session / page behavior research

- Liu, White, Dumais 2010, Weibull dwell -
  https://www.microsoft.com/en-us/research/wp-content/uploads/2010/07/DwellTimeModel_sigir2010.pdf
  Summary: https://www.nngroup.com/articles/how-long-do-users-stay-on-web-pages/
- Weinreich et al. 2008 - https://vsis-www.informatik.uni-hamburg.de/getDoc.php/publications/315/Weinreich-2008_-_Empirical_Study_of_Web_Use.pdf
- Juan et al., M3A bimodal inter-arrival - https://arxiv.org/abs/1606.05978
- Piccardi, Gerlach, West 2023, Wikipedia rhythms - https://arxiv.org/pdf/2305.09497
- Suchacka 2014, bookstore logs - https://annalsz-csis-orgproxy.c9w.net/proceedings/2014/pliks/346.pdf
- AlNoamany, Weigle, Nelson 2013, archive access (Dip/Slide/Dive/Skim is
  NOT scroll) - http://arxiv.org/abs/1309.4009
- Brysbaert 2019, reading rate meta-analysis -
  https://www.researchgate.net/publication/332380784_How_many_words_do_we_read_per_minute_A_review_and_meta-analysis_of_reading_rate
- Dubroy, Balakrishnan 2010, tabbed browsing -
  https://www.dgp.toronto.edu/public_user/ravin/papers/chi2010_tabbedbrowsing.pdf
- Weinreich et al. 2006, revisitation comparison -
  https://archives.iw3c2.org:443/www2006/programme/files/xhtml/18/p018-weinreich/p018-weinreich.html
- Cadez et al., Markov mixtures - https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/tr-2000-18.pdf
- NN/g scrolling attention (consultancy) -
  https://www.nngroup.com/articles/scrolling-and-attention-original-research/
- Baymard cart abandonment (vendor-compiled) -
  https://baymard.com/research-articles/ecommerce-checkout-usability-report-and-benchmark
- Query spelling errors - https://ar5iv.labs.arxiv.org/html/2105.05977
- Richter et al. 2016, CGNAT prevalence (IMC) - via
  https://shifter.io/blog/what-is-cgnat (secondary summary)

## Identity / device population

- Apify fingerprint-suite - https://github.com/apify/fingerprint-suite -
  Apache-2.0, comparator only. Architecture:
  https://deepwiki.com/apify/fingerprint-suite/2-architecture
- BrowserForge - https://github.com/daijro/browserforge - Apache-2.0.
- Scrapfly fpgen - https://pypi.org/project/fpgen/ - code Apache-2.0,
  model terms unverified, do not bundle model.
- Camoufox/Camoucat - https://github.com/daijro/camoufox - browser MPL-2.0,
  drivers MIT. Optional adapter only, never bundled.
- Playwright emulation - https://github.com/microsoft/playwright/blob/main/docs/src/emulation.md
  - Apache-2.0.
- StatCounter Global Stats - https://gs.statcounter.com/faq - CC BY-SA 3.0,
  separate share-alike data file. Pin primary CSV snapshots before encoding.
- Chrome UX Report - https://developer.chrome.com/docs/crux/methodology -
  CC BY 4.0.
- MDN browser-compat-data - https://github.com/mdn/browser-compat-data/ - CC0-1.0.
- Cloudflare Radar - https://radar.cloudflare.com/about - API data
  CC BY-NC 4.0, cross-check only, do not bundle.
- HTTP Archive - https://httparchive.org/faq - dataset license unstated.

## Datasets (fit / validate)

- Bogazici Mouse Dynamics - https://data.mendeley.com/datasets/w6cxr8yc7p/1
  - verify dataset license field before shipping derived parameters.
- GUIDAETA - http://zenodo.org/records/23314867 - paper CC BY, confirm
  Zenodo metadata. https://arxiv.org/abs/2511.20328
- Balabit Mouse Dynamics Challenge - https://github.com/balabit/Mouse-Dynamics-Challenge
  - no formal license; held-out validation only, do not re-host.
- SapiMouse - https://www.ms.sapientia.ro/~manyi/sapimouse/sapimouse.html -
  no data license on page; offline fit only.
- BeCAPTCHA-Mouse - https://github.com/BiDAlab/BeCAPTCHA-Mouse -
  institutional agreement; effectively unavailable.
- CMU Keystroke Benchmark - https://www.cs.cmu.edu/~keystroke/ - no
  explicit license found.
- Buffalo keystroke/mouse - https://www.buffalo.edu/cubs/research/datasets.html
  - request only.
- Aalto mobile typing - https://userinterfaces.aalto.fi/typing37k/ ;
  ITE - https://research.aalto.fi/en/datasets/ite-typing-dataset/ - verify
  CC BY 4.0 on Zenodo.
- OTTO RecSys Dataset - https://github.com/otto-de/recsys-dataset - data
  CC BY 4.0, code MIT.
- RetailRocket - https://www.kaggle.com/datasets/retailrocket/ecommerce-dataset
  - reported CC BY-NC-SA 4.0, validation only.
- Coveo SIGIR eCommerce - https://raw.githubusercontent.com/coveooss/SIGIR-ecom-data-challenge/main/README.md
  - custom research terms.
- YOOCHOOSE RecSys 2015 - https://recsys.acm.org/recsys15/challenge/ -
  reported CC BY-NC-ND 4.0, verify before use.
- AOL search log - https://en.wikipedia.org/wiki/AOL_search_data_leak -
  do not use (license + ethics).
- WebQAmGaze - https://github.com/tfnribeiro/WebQAmGaze - CC BY 4.0.
- EB-NeRD - https://arxiv.org/pdf/2409.20483 - paper CC BY 4.0; dataset
  terms unverified, do not assume.
- ACS PUMS - https://www.census.gov/programs-surveys/acs/microdata.html - CC0.
- IPUMS terms - https://www.ipums.org/about/terms - redistribution and
  International commercial bans.
- BrainRun - https://zenodo.org/records/2598135 - paper states CC0,
  confirm Zenodo metadata.
