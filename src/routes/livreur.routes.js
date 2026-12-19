const express = require("express");
const router = express.Router();
const l = require("../controllers/livreur.controller");

router.get("/", l.getAll);
router.post("/", l.create);
router.put("/:id", l.update);
router.delete("/:id", l.remove);

module.exports = router;
