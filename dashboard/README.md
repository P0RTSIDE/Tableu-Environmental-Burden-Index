# California environmental burden dashboard

Interactive tract dashboard for the California Environmental Burden Index. It reads the Tableau export files and the 2026 SB 535 disadvantaged community list. The page shows the overview map, poverty by burden quintile, health measures by pollution burden quintile, demographic comparison, highest-burden tract table, and a policy section for the laws and designations linked to these communities.

## Run locally

From the repository root, copy the current exports into the dashboard data folder:

```bash
make dashboard
```

Then start the app:

```bash
cd dashboard
npm install
npm run dev -- --hostname 127.0.0.1 --port 43147
```

Open the local dashboard in a browser. Poverty averages use ACS tract population. The health section groups tracts by CalEnviroScreen pollution burden and reports asthma ER visits, heart attack ER visits, low birth weight, diabetes, asthma prevalence, and COPD prevalence. It also compares high and low pollution tracts inside the same poverty third. The policy section uses the CalEPA 2026 SB 535 tract list and published descriptions of EPCRA, AB 32, SB 535, AB 1550, and AB 617. The decisions are ordered by how closely the available tract results line up with burden.
