const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../config/database");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Faux hash : on compare toujours un mot de passe, même si l'email n'existe pas
const DUMMY_HASH = bcrypt.hashSync("mot-de-passe-factice", 10);

function cookieOptions(remember) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    ...(remember ? { maxAge: 7 * 24 * 60 * 60 * 1000 } : {}),
  };
}

exports.register = async (req, res) => {
  try {
    const { email, password, confirmPassword } = req.body || {};
    if (!email || !password || !confirmPassword)
      return res.status(400).json({ message: "Tous les champs sont obligatoires." });
    if (!EMAIL_RE.test(email))
      return res.status(400).json({ message: "Email invalide." });
    if (password.length < 8)
      return res.status(400).json({ message: "Le mot de passe doit contenir au moins 8 caractères." });
    if (password !== confirmPassword)
      return res.status(400).json({ message: "Les mots de passe ne correspondent pas." });

    const mail = email.trim().toLowerCase();
    const [existing] = await pool.query("SELECT IdUtilisateur FROM utilisateur WHERE Email = ?", [mail]);
    if (existing.length > 0)
      return res.status(409).json({ message: "Un compte existe déjà avec cet email." });

    const hash = await bcrypt.hash(password, 10);
    await pool.query("INSERT INTO utilisateur (Email, MotDePasseHash) VALUES (?, ?)", [mail, hash]);
    res.status(201).json({ message: "Compte créé. Tu peux te connecter." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password, remember } = req.body || {};
    if (!email || !password)
      return res.status(400).json({ message: "Email et mot de passe obligatoires." });

    const mail = String(email).trim().toLowerCase();
    const [rows] = await pool.query(
      "SELECT IdUtilisateur, Email, MotDePasseHash FROM utilisateur WHERE Email = ?",
      [mail]
    );
    const user = rows[0];
    const ok = await bcrypt.compare(password, user ? user.MotDePasseHash : DUMMY_HASH);
    if (!user || !ok)
      return res.status(401).json({ message: "Email ou mot de passe incorrect." });

    const token = jwt.sign(
      { id: user.IdUtilisateur, email: user.Email },
      process.env.JWT_SECRET,
      { expiresIn: remember ? "7d" : "1d" }
    );
    res.cookie("token", token, cookieOptions(!!remember));
    res.json({ user: { id: user.IdUtilisateur, email: user.Email } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erreur serveur." });
  }
};

exports.logout = (req, res) => {
  res.clearCookie("token", { path: "/" });
  res.json({ message: "Déconnecté." });
};

exports.me = (req, res) => {
  res.json({ user: req.user });
};
