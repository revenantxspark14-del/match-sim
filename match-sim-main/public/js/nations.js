// National teams. Ratings (1-100) are rough strength estimates, not official rankings. Edit them on the Teams tab.
// [name, code, flag, confederation, rating]
const RAW = [
  // UEFA
  ["Spain", "ESP", "🇪🇸", "UEFA", 92], ["France", "FRA", "🇫🇷", "UEFA", 91], ["England", "ENG", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "UEFA", 90],
  ["Portugal", "POR", "🇵🇹", "UEFA", 88], ["Germany", "GER", "🇩🇪", "UEFA", 87], ["Netherlands", "NED", "🇳🇱", "UEFA", 86],
  ["Italy", "ITA", "🇮🇹", "UEFA", 85], ["Belgium", "BEL", "🇧🇪", "UEFA", 83], ["Croatia", "CRO", "🇭🇷", "UEFA", 82],
  ["Switzerland", "SUI", "🇨🇭", "UEFA", 78], ["Denmark", "DEN", "🇩🇰", "UEFA", 77], ["Austria", "AUT", "🇦🇹", "UEFA", 77],
  ["Norway", "NOR", "🇳🇴", "UEFA", 76], ["Turkey", "TUR", "🇹🇷", "UEFA", 76], ["Ukraine", "UKR", "🇺🇦", "UEFA", 74],
  ["Poland", "POL", "🇵🇱", "UEFA", 73], ["Serbia", "SRB", "🇷🇸", "UEFA", 73], ["Sweden", "SWE", "🇸🇪", "UEFA", 72],
  ["Czechia", "CZE", "🇨🇿", "UEFA", 71], ["Scotland", "SCO", "🏴󠁧󠁢󠁳󠁣󠁴󠁿", "UEFA", 71], ["Hungary", "HUN", "🇭🇺", "UEFA", 70],
  ["Wales", "WAL", "🏴󠁧󠁢󠁷󠁬󠁳󠁿", "UEFA", 68], ["Greece", "GRE", "🇬🇷", "UEFA", 68], ["Romania", "ROU", "🇷🇴", "UEFA", 67],
  ["Slovakia", "SVK", "🇸🇰", "UEFA", 66], ["Slovenia", "SVN", "🇸🇮", "UEFA", 65], ["Republic of Ireland", "IRL", "🇮🇪", "UEFA", 64],
  ["Albania", "ALB", "🇦🇱", "UEFA", 64], ["Iceland", "ISL", "🇮🇸", "UEFA", 62], ["Finland", "FIN", "🇫🇮", "UEFA", 61],
  ["Northern Ireland", "NIR", "🇬🇧", "UEFA", 60], ["Bosnia and Herzegovina", "BIH", "🇧🇦", "UEFA", 62], ["Georgia", "GEO", "🇬🇪", "UEFA", 63],
  // CONMEBOL
  ["Argentina", "ARG", "🇦🇷", "CONMEBOL", 94], ["Brazil", "BRA", "🇧🇷", "CONMEBOL", 89], ["Uruguay", "URU", "🇺🇾", "CONMEBOL", 84],
  ["Colombia", "COL", "🇨🇴", "CONMEBOL", 83], ["Ecuador", "ECU", "🇪🇨", "CONMEBOL", 76], ["Paraguay", "PAR", "🇵🇾", "CONMEBOL", 70],
  ["Chile", "CHI", "🇨🇱", "CONMEBOL", 66], ["Peru", "PER", "🇵🇪", "CONMEBOL", 64], ["Venezuela", "VEN", "🇻🇪", "CONMEBOL", 62], ["Bolivia", "BOL", "🇧🇴", "CONMEBOL", 55],
  // CAF
  ["Morocco", "MAR", "🇲🇦", "CAF", 82], ["Senegal", "SEN", "🇸🇳", "CAF", 78], ["Egypt", "EGY", "🇪🇬", "CAF", 72], ["Nigeria", "NGA", "🇳🇬", "CAF", 72],
  ["Algeria", "ALG", "🇩🇿", "CAF", 72], ["Ivory Coast", "CIV", "🇨🇮", "CAF", 73], ["Tunisia", "TUN", "🇹🇳", "CAF", 68], ["Cameroon", "CMR", "🇨🇲", "CAF", 68],
  ["Mali", "MLI", "🇲🇱", "CAF", 66], ["Ghana", "GHA", "🇬🇭", "CAF", 67], ["South Africa", "RSA", "🇿🇦", "CAF", 63], ["DR Congo", "COD", "🇨🇩", "CAF", 66],
  ["Burkina Faso", "BFA", "🇧🇫", "CAF", 62], ["Cape Verde", "CPV", "🇨🇻", "CAF", 61],
  // AFC
  ["Japan", "JPN", "🇯🇵", "AFC", 80], ["Iran", "IRN", "🇮🇷", "AFC", 76], ["South Korea", "KOR", "🇰🇷", "AFC", 76], ["Australia", "AUS", "🇦🇺", "AFC", 71],
  ["Saudi Arabia", "KSA", "🇸🇦", "AFC", 62], ["Qatar", "QAT", "🇶🇦", "AFC", 61], ["Uzbekistan", "UZB", "🇺🇿", "AFC", 62], ["Iraq", "IRQ", "🇮🇶", "AFC", 58],
  ["Jordan", "JOR", "🇯🇴", "AFC", 60], ["United Arab Emirates", "UAE", "🇦🇪", "AFC", 57], ["China", "CHN", "🇨🇳", "AFC", 52], ["India", "IND", "🇮🇳", "AFC", 40],
  // CONCACAF
  ["United States", "USA", "🇺🇸", "CONCACAF", 77], ["Mexico", "MEX", "🇲🇽", "CONCACAF", 76], ["Canada", "CAN", "🇨🇦", "CONCACAF", 70], ["Panama", "PAN", "🇵🇦", "CONCACAF", 62],
  ["Costa Rica", "CRC", "🇨🇷", "CONCACAF", 60], ["Jamaica", "JAM", "🇯🇲", "CONCACAF", 60], ["Honduras", "HON", "🇭🇳", "CONCACAF", 54], ["Haiti", "HAI", "🇭🇹", "CONCACAF", 50], ["Curaçao", "CUW", "🇨🇼", "CONCACAF", 50],
  // OFC
  ["New Zealand", "NZL", "🇳🇿", "OFC", 56], ["New Caledonia", "NCL", "🇳🇨", "OFC", 35], ["Fiji", "FIJ", "🇫🇯", "OFC", 30],
];

export const CONFEDS = {
  UEFA: "Europe (UEFA)", CONMEBOL: "South America (CONMEBOL)", CAF: "Africa (CAF)", AFC: "Asia (AFC)", CONCACAF: "North & Central America (CONCACAF)", OFC: "Oceania (OFC)",
};

export const NATIONS = RAW.map(([name, code, flag, confed, rating]) => ({ name, code, flag, confed, rating }));

/** Fresh team records ready for the Teams tab. Each one is marked as a national team and keeps its confederation. */
export function nationalTeams(filter = {}, uid) {
  let list = NATIONS;
  if (filter.confeds && filter.confeds.length) list = list.filter(n => filter.confeds.includes(n.confed));
  list = [...list].sort((a, b) => b.rating - a.rating);
  if (filter.top) list = list.slice(0, filter.top);
  return list.map(n => ({ id: uid(), name: n.name, rating: n.rating, country: n.code, flag: n.flag, confed: n.confed, pot: null, national: true }));
}

export const flagOf = r => (r && r.flag ? r.flag + " " : "");
