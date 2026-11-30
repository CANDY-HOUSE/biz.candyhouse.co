import { useSyncExternalStore } from 'react';
import { isAppShell, requestNative } from '@/services/appBridge';

const appearanceKey = 'bizAppearance';
const listeners = new Set();

// What the APP draws outside the page. Without cover, the startup cover keeps the system launch screen's color.
const shellColors = {
  light: { tone: 'light', background: '#FFFFFF' },
  dark: { tone: 'dark', background: '#000000', cover: '#000000' },
};

const saved = () => {
  try {
    return localStorage.getItem(appearanceKey) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

let appearance = saved();
// The current page's own colors at the top and bottom edges, so the APP's bars continue the page.
let pageColors = null;
let sentColors = '';

const sendShellColors = () => {
  if (!isAppShell) return;
  const colors = { ...shellColors[appearance], ...pageColors };
  const message = JSON.stringify(colors);
  if (message === sentColors) return;
  sentColors = message;
  requestNative('setAppearance', colors).catch(() => {
    sentColors = '';
  });
};

const applyToDocument = () => {
  document.documentElement.dataset.theme = appearance;
  document.documentElement.style.colorScheme = shellColors[appearance].tone;
};

// Before the first render, so the page never flashes the other appearance.
applyToDocument();
sendShellColors();

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

const getSnapshot = () => appearance;

// A device preference: also called after sign-out clears storage.
export const saveAppearance = () => {
  try {
    localStorage.setItem(appearanceKey, appearance);
  } catch {
    /* Without storage the choice lasts for this page only. */
  }
};

export const setAppearance = (value) => {
  appearance = value;
  saveAppearance();
  applyToDocument();
  // A page that reports its colors sends them once they settle; the defaults in between would flash.
  if (!pageColors) sendShellColors();
  listeners.forEach((listener) => listener());
};

export const useAppearance = () => useSyncExternalStore(subscribe, getSnapshot);

/** @param {{ background: string, bottom: string }} colors '#RRGGBB' at the page's top and bottom edges */
export const setPageColors = (colors) => {
  pageColors = colors;
  sendShellColors();
};
