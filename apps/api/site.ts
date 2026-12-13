import express from "express";
import { resolve } from "node:path";
import { app } from "./index";

export const site = express();
site.disable("x-powered-by");
site.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  next();
});
site.use(
  "/assets",
  express.static(resolve("dist/web/assets"), { immutable: true, maxAge: "1y", index: false }),
);
site.get(["/cabinet", "/dispatcher.html"], (req, res, next) => {
  if (req.path === "/cabinet/") return next();
  res.redirect(308, "/cabinet/" + req.originalUrl.slice(req.path.length));
});
site.get(["/", "/cabinet/"], (req, res) => {
  res.set("Cache-Control", "no-cache");
  res.sendFile(req.path === "/" ? "index.html" : "cabinet/index.html", { root: resolve("dist/web") });
});
site.use(app);
