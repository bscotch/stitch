/**
 * Dev server only: stand-ins for the theme variables that VSCode adds to
 * webviews, with a menu for switching between them.
 */
import './theme.css';

const themes = ['vscode-dark', 'vscode-light', 'vscode-high-contrast'];
const storageKey = 'stitch-dev-theme';

function setTheme(theme: string) {
	document.body.classList.remove(...themes);
	document.body.classList.add(theme);
	localStorage.setItem(storageKey, theme);
}

const select = document.createElement('select');
select.id = 'dev-theme';
select.title = 'Theme (dev server only)';
for (const theme of themes) {
	select.add(new Option(theme));
}
select.value = localStorage.getItem(storageKey) ?? themes[0];
select.addEventListener('change', () => setTheme(select.value));
document.body.append(select);
setTheme(select.value);
