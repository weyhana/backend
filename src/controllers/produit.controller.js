const db = require('../config/database');

// Texte nettoyé, ou null si vide
const clean = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// L'image doit être un lien http(s)
const cleanImage = (v) => {
    const url = clean(v, 500);
    if (url && !/^https?:\/\//i.test(url)) return 'INVALID';
    return url;
};

const getProduits = async (req, res) => {
    try {
        const [produits] = await db.query('SELECT * FROM produit');
        res.status(200).json(produits);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: error.message });
    }
};

const getProduitById = async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await db.query(
            'SELECT * FROM produit WHERE id_produit = ?',
            [id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: 'Produit introuvable' });
        }

        res.status(200).json(rows[0]);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const addProduit = async (req, res) => {
    try {
        const { Nom, Prix, Stock, Image, Description, Categorie } = req.body;

        const image = cleanImage(Image);
        if (image === 'INVALID') {
            return res.status(400).json({ message: "Le lien de l'image doit commencer par http:// ou https://" });
        }

        const [result] = await db.query(
            'INSERT INTO produit (nom, prix, stock, image_url, description, categorie) VALUES (?, ?, ?, ?, ?, ?)',
            [Nom, Prix, Stock, image, clean(Description, 2000), clean(Categorie, 60)]
        );

        res.status(201).json({
            message: 'Produit ajouté avec succès',
            IdProduit: result.insertId
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const updateProduit = async (req, res) => {
    try {
        const { id } = req.params;
        const { Nom, Prix, Stock, Image, Description, Categorie } = req.body;

        const image = cleanImage(Image);
        if (image === 'INVALID') {
            return res.status(400).json({ message: "Le lien de l'image doit commencer par http:// ou https://" });
        }

        // COALESCE : un champ laissé vide conserve la valeur déjà enregistrée
        const [result] = await db.query(
            `UPDATE produit
                SET nom = ?, prix = ?, stock = ?,
                    image_url = COALESCE(?, image_url),
                    description = COALESCE(?, description),
                    categorie = COALESCE(?, categorie)
              WHERE id_produit = ?`,
            [Nom, Prix, Stock, image, clean(Description, 2000), clean(Categorie, 60), id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Produit introuvable' });
        }

        res.status(200).json({ message: 'Produit modifié avec succès' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const deleteProduit = async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await db.query(
            'DELETE FROM produit WHERE id_produit = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Produit introuvable' });
        }

        res.status(200).json({ message: 'Produit supprimé avec succès' });
    } catch (error) {
        // Produit déjà présent dans des commandes : MySQL refuse la suppression
        if (error.code === 'ER_ROW_IS_REFERENCED_2') {
            return res.status(409).json({
                message: "Ce produit figure dans des commandes : impossible de le supprimer. Mets son stock à 0 : il apparaîtra « épuisé » sur le site."
            });
        }
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getProduits,
    getProduitById,
    addProduit,
    updateProduit,
    deleteProduit
};
