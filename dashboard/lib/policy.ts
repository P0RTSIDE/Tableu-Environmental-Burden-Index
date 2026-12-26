export type PolicyDecision = {
  id: "epcra" | "ab32" | "sb535" | "ab1550" | "ab617" | "designation";
  year: string;
  title: string;
  detail: string;
  source: string;
  href: string;
};

export const POLICY_DECISIONS: PolicyDecision[] = [
  {
    id: "epcra",
    year: "1986",
    title: "Emergency Planning and Community Right-to-Know Act",
    detail:
      "Section 313 created the Toxics Release Inventory. Covered facilities report toxic chemical releases each year. This dashboard uses those facility locations for pollution proximity.",
    source: "U.S. Environmental Protection Agency",
    href: "https://www.epa.gov/toxics-release-inventory-tri-program/history-toxics-release-inventory-tri-program",
  },
  {
    id: "ab32",
    year: "2006",
    title: "AB 32, Global Warming Solutions Act",
    detail:
      "Directed California to cut greenhouse gas emissions and led to the climate investment program funded by Cap-and-Invest proceeds.",
    source: "California Air Resources Board",
    href: "https://ww2.arb.ca.gov/resources/fact-sheets/ab-32-global-warming-solutions-act-2006",
  },
  {
    id: "sb535",
    year: "2012",
    title: "SB 535, disadvantaged community investments",
    detail:
      "Requires a minimum share of California Climate Investments to benefit disadvantaged communities. CalEPA identifies those communities with CalEnviroScreen.",
    source: "Office of Environmental Health Hazard Assessment",
    href: "https://oehha.ca.gov/calenviroscreen/sb535",
  },
  {
    id: "ab1550",
    year: "2016",
    title: "AB 1550, priority population funding",
    detail:
      "Set the current minimums: at least 25 percent of funds for disadvantaged communities, at least 5 percent for low-income communities or households, and at least 5 percent for low-income communities or households within half a mile of a disadvantaged community.",
    source: "California Climate Investments",
    href: "https://www.caclimateinvestments.ca.gov/priority-populations",
  },
  {
    id: "ab617",
    year: "2017",
    title: "AB 617, Community Air Protection Program",
    detail:
      "Requires local monitoring and community emissions reduction plans in neighborhoods with high cumulative air pollution exposure. CARB has selected 19 communities.",
    source: "California Air Resources Board",
    href: "https://ww2.arb.ca.gov/capp/com/selected-communities-in-the-program",
  },
  {
    id: "designation",
    year: "2026",
    title: "CalEPA disadvantaged community designation",
    detail:
      "In September 2026, CalEPA released the 2026 designation based on CalEnviroScreen 5.0. The list includes the highest 25 percent of overall scores, high pollution tracts with low population, carry-over tracts from the 2022 list, and tribal lands.",
    source: "Office of Environmental Health Hazard Assessment",
    href: "https://oehha.ca.gov/calenviroscreen/sb535",
  },
];

export const AB617_COMMUNITIES: { name: string; district: string }[] = [
  { name: "Bayview Hunters Point", district: "Bay Area Air District" },
  { name: "East Oakland", district: "Bay Area Air District" },
  { name: "Richmond, North Richmond, San Pablo", district: "Bay Area Air District" },
  { name: "West Oakland", district: "Bay Area Air District" },
  { name: "Calexico, El Centro, Heber", district: "Imperial County Air Pollution Control District" },
  { name: "North Imperial Phase 1", district: "Imperial County Air Pollution Control District" },
  { name: "South Sacramento/Florin", district: "Sacramento Metropolitan Air Quality Management District" },
  { name: "International Border Communities", district: "San Diego Air Pollution Control District" },
  { name: "Portside Communities", district: "San Diego Air Pollution Control District" },
  { name: "Arvin/Lamont", district: "San Joaquin Valley Air Pollution Control District" },
  { name: "Shafter", district: "San Joaquin Valley Air Pollution Control District" },
  { name: "South Central Fresno", district: "San Joaquin Valley Air Pollution Control District" },
  { name: "Stockton", district: "San Joaquin Valley Air Pollution Control District" },
  { name: "Eastern Coachella Valley", district: "South Coast Air Quality Management District" },
  { name: "East Los Angeles, Boyle Heights, West Commerce", district: "South Coast Air Quality Management District" },
  { name: "San Bernardino, Muscoy", district: "South Coast Air Quality Management District" },
  { name: "Southeast Los Angeles", district: "South Coast Air Quality Management District" },
  { name: "South Los Angeles", district: "South Coast Air Quality Management District" },
  { name: "Wilmington, Carson, West Long Beach", district: "South Coast Air Quality Management District" },
];
