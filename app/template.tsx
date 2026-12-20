"use client";

import { useEffect, type ReactNode } from "react";
import { motion } from "motion/react";

// The first paint is never animated (it would delay LCP); only in-app navigations are.
let hasNavigated = false;

/** Screen-to-screen transition, like moving between tabs in a native app. */
export default function Template({ children }: { children: ReactNode }) {
  const animate = hasNavigated;
  useEffect(() => {
    hasNavigated = true;
  }, []);

  return (
    <motion.div
      className="flex flex-1 flex-col"
      initial={animate ? { opacity: 0, y: 6 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      {children}
    </motion.div>
  );
}
