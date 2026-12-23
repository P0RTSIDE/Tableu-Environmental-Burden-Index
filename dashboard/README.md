# California environmental burden dashboard

Interactive tract dashboard for the California Environmental Burden Index. It reads the Tableau export files and shows the overview map, asthma by quintile, demographic comparison, and highest-burden tract table.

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

Open the local dashboard in a browser. The map, charts, and table use ACS tract population for demographic averages and PLACES adult population for asthma averages.
