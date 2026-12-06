const db = require('../config/database');

const getClients = async (req, res) => {
    try {
        const [clients] = await db.query('SELECT * FROM client');
        res.status(200).json(clients);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: error.message });
    }
};

const getClientById = async (req, res) => {
    try {
        const { id } = req.params;
        const [rows] = await db.query(
            'SELECT * FROM client WHERE IdClient = ?',
            [id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ message: 'Client introuvable' });
        }

        res.status(200).json(rows[0]);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const addClient = async (req, res) => {
    try {
        const { Nom, Prenom, Telephone, Email, Ville } = req.body;

        const [result] = await db.query(
            `INSERT INTO client (Nom, Prenom, Telephone, Email, Ville)
             VALUES (?, ?, ?, ?, ?)`,
            [Nom, Prenom, Telephone, Email, Ville]
        );

        res.status(201).json({
            message: 'Client ajouté avec succès',
            IdClient: result.insertId
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const updateClient = async (req, res) => {
    try {
        const { id } = req.params;
        const { Nom, Prenom, Telephone, Email, Ville } = req.body;

        const [result] = await db.query(
            `UPDATE client
             SET Nom = ?, Prenom = ?, Telephone = ?, Email = ?, Ville = ?
             WHERE IdClient = ?`,
            [Nom, Prenom, Telephone, Email, Ville, id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Client introuvable' });
        }

        res.status(200).json({ message: 'Client modifié avec succès' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

const deleteClient = async (req, res) => {
    try {
        const { id } = req.params;

        const [result] = await db.query(
            'DELETE FROM client WHERE IdClient = ?',
            [id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ message: 'Client introuvable' });
        }

        res.status(200).json({ message: 'Client supprimé avec succès' });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

module.exports = {
    getClients,
    getClientById,
    addClient,
    updateClient,
    deleteClient
};