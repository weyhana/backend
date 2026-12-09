const express = require("express");
const router = express.Router();
const c = require("../controllers/commande.controller");

router.get("/", c.getAll);
router.get("/:id", c.getById);
router.post("/", c.create);
router.put("/:id/statut", c.updateStatut);
router.delete("/:id", c.remove);

module.exports = router;
