const express = require("express");
const router = express.Router();
const b = require("../controllers/boutique.controller");

// Limiteur simple en mémoire : 10 commandes par adresse IP toutes les 10 minutes
const hits = new Map();
function limiteCommandes(req, res, next) {
  const ip = String(req.headers["x-forwarded-for"] || req.ip || "").split(",")[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 10) return res.status(429).json({ message: "Trop de commandes. Réessaie dans quelques minutes." });
  recent.push(now);
  hits.set(ip, recent);
  next();
}

router.get("/produits", b.produits);
router.post("/commandes", limiteCommandes, b.commander);
router.get("/suivi/:numero", b.suivi);

module.exports = router;
