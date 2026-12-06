# Project Lifeline

Project Lifeline is an educational hospital emergency and resource-management prototype. The original Python/Streamlit project, tests, and requirements are preserved in [`lifeline.zip`](lifeline.zip).

## GitHub Pages edition

The `site/` dashboard is a static browser edition. Its synthetic history, held-out metrics, and Random Forest are generated from the Python project during the Pages workflow; scenario forecasting, capacity estimates, illustrative triage scoring, and staffing allocation then run in the browser. The static edition uses the reproducible default model and synthetic dataset rather than retraining interactively.

To publish it, enable **Settings → Pages → Build and deployment → Source → GitHub Actions**. The workflow at `.github/workflows/pages.yml` builds and deploys the site on pushes to `main` and on manual runs. The expected URL is `https://dubeydi2005.github.io/project-lifeline/`.

All data is synthetic. Triage scoring and optimization are educational prototypes, not clinically validated systems; they must not be used for patient care or operational decisions.
