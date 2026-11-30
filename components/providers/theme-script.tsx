const THEME_SCRIPT = `(function(){try{var cached=localStorage.getItem("75ordie.theme");var raw=localStorage.getItem("75ordie.app-data.v1");var data=raw?JSON.parse(raw):null;var pref=cached||(data&&data.preferences&&data.preferences.theme)||"emerald";var theme=(pref==="emerald"||pref==="dark"||pref==="system")?pref:(pref==="spiderman"?"emerald":"system");var emerald=theme==="emerald";var dark=emerald||theme==="dark"||(theme==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var root=document.documentElement;root.classList.toggle("emerald",emerald);root.classList.toggle("dark",dark);root.classList.toggle("system",theme==="system");root.style.colorScheme=dark?"dark":"light";}catch(e){var root=document.documentElement;root.classList.remove("system");root.classList.add("emerald");root.classList.add("dark");root.style.colorScheme="dark";}})();`;

/** Runs before paint so the stored theme applies without a flash. */
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
