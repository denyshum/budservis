const paths = {
  people: "M3 20v-2a6 5 0 0 1 12 0v2M9 3a4 4 0 1 1 0 8 4 4 0 1 1 0-8M16 4a4 4 0 0 1 0 7m1 2a5 5 0 0 1 4 5v2",
  queue: "M3 4h18v16H3zM10 4v16M3 9h7M3 14h7M14 9h4m-4 4h3",
  board: "M3 4h4v16H3zm7 0h4v10h-4zm7 0h4v13h-4z",
  buildings: "M2 21h20M4 21V5l10-3v19M14 8h6v13M8 8h2m-2 4h2m-2 4h2m7-4h.2m-.2 4h.2",
  sort: "M6 3v18l-4-4m4 4 4-4M12 5h10m-10 5h7m-7 5h4",
  date: "M3 5h18v16H3zM8 3v4m8-4v4M3 10h18M8 14h2m4 0h2m-8 3h2",
  copy: "M9 9h12v12H9zM15 6V3H3v12h3",
  chat: "M7 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-5 4zM8 9h8m-8 4h5",
  phone: "M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4q0 2-3 1Q5 18 3 6q0-3 1-3Z",
  telegram: "M21 3 2 11l7 2 8-6-6 7 7 5zM9 13l1 6 3.5-3",
  fan: "M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M12 10c-5-1-5-8 1-8s0 5 0 8m1 2c1-5 8-5 8 1s-5 0-8 0m-2 1c5 1 5 8-1 8s0-5 0-8m-1-2c-1 5-8 5-8-1s5 0 8 0",
  drain: "M3 3h10m-8 0v9a7 7 0 0 0 7 7h9M11 3v8q0 2 2 2h8m0-2v10M3 7h10M17 11v10",
  cube: "M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 22V12M7.5 4.5l9 5",
  up: "M5 19 19 5M5 5h14v14",
  heat: "M4 5h16v14H4zM8 5v14M12 5v14M16 5v14M2 8h2M20 16h2M6 19v2m12-2v2",
  bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
  house: "M3 10 12 3l9 7v11H3zM9 21v-7h6v7",
  plus: "M4 12h16M12 4v16",
  tools: "M14 6a5 5 0 0 0-6-4l3 3-3 3-3-3a5 5 0 0 0 6 6l9 9a2 2 0 0 0 2-3l-8-8z",
  down: "M12 3v18M5 14l7 7 7-7",

  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  door: "M10 4h10v16H10M2 12h13m-5-5 5 5-5 5",
  menu: "M2 6h20M2 12h20M2 18h20",
  go: "M3 12h18m-7-7 7 7-7 7",
  water: "M12 2C10 6 4 11 4 15a8 8 0 0 0 16 0c0-4-6-9-8-13M8 15q0 3 3 3",
  lift: "M3 2h18v20H3zM12 2v20M7.5 16V8m-2 2 2-2 2 2m7-2v8m-2-2 2 2 2-2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  book: "M6 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M4 17h16M9 8h6M9 12h4",
  arrow: "m9 6 6 6-6 6",
  close: "M6 6l12 12M6 18 18 6",
  link: "M9 15l6-6M10 6l2-2a5 5 0 0 1 8 8l-2 2M6 10l-2 2a5 5 0 0 0 8 8l2-2",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  alert: "M10 4a2.3 2.3 0 0 1 4 0l8 14q1 3-2 3H4q-3 0-2-3zM12 10v4m0 3v.2",
  check: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
