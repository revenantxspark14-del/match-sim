import { DEFAULT_OPTS } from "./sim.js";

const KEY = "fixture-sim.v1";
export const state = { version: 1, teams: [], myTeamId: null, opts: { ...DEFAULT_OPTS }, tournaments: [], formats: [] };

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) adopt(JSON.parse(raw));
  } catch (e) {}
}
export function adopt(obj) {
  if (!obj || !Array.isArray(obj.teams) || !Array.isArray(obj.tournaments)) throw new Error("This file is not a saved simulator.");
  state.teams = obj.teams;
  state.myTeamId = obj.myTeamId || null;
  state.opts = { ...DEFAULT_OPTS, ...(obj.opts || {}) };
  state.tournaments = obj.tournaments;
  state.formats = Array.isArray(obj.formats) ? obj.formats : [];
}
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
}

const NAMES = ["Northport United", "Redhaven FC", "Ashford Athletic", "Blue Harbor", "Crown City", "Delmar Rovers", "Eastgate FC", "Falcon Park", "Greywater Town", "Highmoor", "Ironbridge FC", "Jadeport", "Kingsfield", "Lakeshore City", "Marlow Albion", "Newbridge", "Oakwood Rangers", "Pinecrest", "Queensway", "Ravenhill", "Stonebridge", "Thornton Villa", "Union Vale", "Valley Forge FC", "Westbrook", "Yarrow Town", "Zenith FC", "Amberley", "Brightwater", "Cinder Hill", "Duskwood", "Elmhurst", "Foxglove", "Granite City", "Harborview", "Ivywood"];
const COUNTRIES = ["ALD", "BRN", "CRV", "DLM", "ESK", "FJR", "GLN", "HRZ", "ITH", "JVA", "KST", "LMR"];

/** 36 made-up teams with ratings from 92 down to the mid 40s, and 12 made-up countries. */
export function sampleTeams() {
  return NAMES.map((name, i) => ({ id: uid(), name, rating: Math.round(92 - i * 1.3 + ((i * 7) % 5) - 2), country: COUNTRIES[i % COUNTRIES.length], pot: null }));
}
