const express = require("express");
const router = express.Router();
const auth = require("../controllers/auth.controller");
const requireAuth = require("../middleware/auth.middleware");

router.post("/register", auth.register);
router.post("/login", auth.login);
router.post("/reset-password", auth.resetPassword);
router.post("/logout", auth.logout);
router.get("/me", requireAuth, auth.me);

module.exports = router;
