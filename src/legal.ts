// Entry for the static legal pages (Impressum, Datenschutz, Nutzungsbedingungen, Widerruf).
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/sora';
import './theme.css';
import './landing.css';
import './legal.css';
import { leaveAppOnHomeLinks } from './home-links';

document.documentElement.dataset.theme = 'light';
leaveAppOnHomeLinks();
