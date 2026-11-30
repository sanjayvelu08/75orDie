const THEME_SCRIPT = `(function(){try{var cached=localStorage.getItem("75ordie.theme");var raw=localStorage.getItem("75ordie.app-data.v1");var data=raw?JSON.parse(raw):null;var pref=cached||(data&&data.preferences&&data.preferences.theme)||"dark";var theme=(pref==="dark"||pref==="spiderman"||pref==="system")?pref:"system";var spider=theme==="spiderman";var dark=theme==="dark"||(theme==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var root=document.documentElement;root.classList.toggle("spiderman",spider);root.classList.toggle("dark",!spider&&dark);root.classList.toggle("system",theme==="system");root.style.colorScheme=(spider||dark)?"dark":"light";}catch(e){document.documentElement.classList.remove("spiderman");document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}})();`;

/** Runs before paint so the stored theme applies without a flash. */
export function ThemeScript() {
  return <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
