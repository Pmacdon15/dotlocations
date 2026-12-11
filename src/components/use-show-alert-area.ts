"use client";

import { useState } from "react";

const ALERT_AREA_KEY = "dotlocations:show-alert-area";

/** Whether the user wants their alert radius drawn on the map; remembered between visits. */
export function useShowAlertArea(): [boolean, () => void] {
  const [show, setShow] = useState(() => {
    try {
      return localStorage.getItem(ALERT_AREA_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const toggle = () =>
    setShow((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(ALERT_AREA_KEY, next ? "1" : "0");
      } catch {
        // Storage blocked: the choice just lasts for this visit.
      }
      return next;
    });
  return [show, toggle];
}
