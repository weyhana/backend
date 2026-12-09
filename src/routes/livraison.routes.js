const express = require("express");
const router = express.Router();
const l = require("../controllers/livraison.controller");

router.get("/", l.getAll);
router.get("/:id", l.getById);
router.put("/:id", l.update);
router.post("/:id/etapes", l.addEtape);

module.exports = router;
