const jwt = require("jsonwebtoken");

module.exports = function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies.token;
  if (!token) return res.status(401).json({ message: "Non authentifié." });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.user = { id: payload.id, email: payload.email };
    next();
  } catch (err) {
    res.clearCookie("token", { path: "/" }); // cookie périmé ou falsifié
    res.status(401).json({ message: "Session expirée." });
  }
};
