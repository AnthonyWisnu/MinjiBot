import { Prestige } from "./career/prestige";

export type { CareerOverview, CareerShiftResult, StartupOverview, StartupDividendResult, LoanOverview, LoanActionResult, InsuranceOverview, ReleaseStatusResult, PrestigeOverview, RebirthResult, TopPrestigeEntry, TopStartupEntry, AssetSummary } from "./career/career.types";
export { applyDebtCollectorSeizure } from "./economy/pinjol.service";

export class CareerPrestigeService extends Prestige {}

export const careerPrestigeService = new CareerPrestigeService();
