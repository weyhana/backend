const express = require("express");
const router = express.Router();
const l = require("../controllers/livraison.controller");

router.get("/", l.getAll);
router.get("/:id", l.getById);
router.put("/:id", l.update);
router.post("/:id/demarrer", l.demarrer);
router.post("/:id/terminer", l.terminer);
router.post("/:id/annuler", l.annuler);

module.exports = router;
