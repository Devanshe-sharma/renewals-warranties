import React, { createContext, useContext, useEffect, useState } from "react";

// Below this width the sidebar becomes a slide-out menu opened from the
// navbar's ☰ button. Must match the 900px breakpoint in responsive.css.
export const MOBILE_BREAKPOINT = 900;

const LayoutContext = createContext({ isMobile: false, menuOpen: false, setMenuOpen: () => {} });

// Re-renders on resize; true when the window is at most `maxWidth` wide.
export function useMediaQuery(maxWidth) {
  const query = `(max-width: ${maxWidth}px)`;
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export function LayoutProvider({ children }) {
  const isMobile = useMediaQuery(MOBILE_BREAKPOINT);
  const [menuOpen, setMenuOpen] = useState(false);

  // Close the slide-out menu if the screen grows back to desktop width.
  useEffect(() => { if (!isMobile) setMenuOpen(false); }, [isMobile]);

  return (
    <LayoutContext.Provider value={{ isMobile, menuOpen, setMenuOpen }}>
      {children}
    </LayoutContext.Provider>
  );
}

export const useLayout = () => useContext(LayoutContext);
