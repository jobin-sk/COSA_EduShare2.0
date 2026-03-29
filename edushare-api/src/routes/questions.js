const express = require("express");
const pool = require("../db/pool");
const router = express.Router();

// GET /api/questions?sectionId=... or ?subjectId=...
router.get("/", async (req, res) => {
    try {
        const { sectionId, subjectId, nodeId, nodeIdExact } = req.query;
        
        let query = "SELECT * FROM QuestionPool";
        const params = [];
        let whereClauses = [];

        if (sectionId) {
            whereClauses.push("SectionID = ?");
            params.push(sectionId);
        } else if (nodeIdExact) {
            whereClauses.push("SectionID = ?");
            params.push(nodeIdExact);
        } else if (nodeId) {
            whereClauses.push("SectionID = ?");
            params.push(nodeId);
        } else if (subjectId) {
            query = `
                SELECT q.* FROM QuestionPool q
                INNER JOIN Section s ON q.SectionID = s.SectionID
                INNER JOIN SubTopic st ON s.SubTopicID = st.SubTopicID
                INNER JOIN Topic t ON st.TopicID = t.TopicID
                WHERE t.SubjectID = ?
            `;
            params.push(subjectId);
        }

        if (whereClauses.length > 0 && !subjectId) {
            query += " WHERE " + whereClauses.join(" AND ");
        }

        query += " ORDER BY OrderNumber ASC, CreatedAt DESC";

        const [rows] = await pool.execute(query, params);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Database error" });
    }
});

// GET /api/questions/mock
router.get("/mock", (req, res) => {
    const bank = {
        MCQ: [
            {
                text: "What does the character reveal about their motivation in this scene?",
                options: [
                    { text: "They are driven by a hidden desire for revenge.", correct: true },
                    { text: "They simply want to impress their peers.", correct: false },
                    { text: "They are confused and have no clear goal.", correct: false },
                    { text: "They want to leave the town immediately.", correct: false }
                ]
            },
            {
                text: "Which theme is most prominent in the dialogue between the protagonist and antagonist?",
                options: [
                    { text: "The corruption of power.", correct: true },
                    { text: "The beauty of nature.", correct: false },
                    { text: "The importance of technology.", correct: false },
                    { text: "The joy of childhood.", correct: false }
                ]
            },
            {
                text: "What is the significance of the prop introduced in this scene?",
                options: [
                    { text: "It symbolizes the character's lost innocence.", correct: true },
                    { text: "It serves no purpose other than decoration.", correct: false },
                    { text: "It is a distraction from the main plot.", correct: false },
                    { text: "It will be used as a weapon later.", correct: false }
                ]
            },
            {
                text: "How does the setting influence the mood of this scene?",
                options: [
                    { text: "The storm creates a sense of impending danger.", correct: true },
                    { text: "The sunny meadow makes everyone feel happy.", correct: false },
                    { text: "The crowded room creates a sense of community.", correct: false },
                    { text: "The setting is neutral and has no effect.", correct: false }
                ]
            }
        ],
        TF: [
            "This scene marks the turning point (climax) of the act.",
            "The protagonist lies to the antagonist in this scene.",
            "The tone of the scene is mostly humorous and lighthearted.",
            "A new major character is introduced in this scene."
        ],
        SA: [
            "Explain the mood of this scene in one or two sentences.",
            "Describe a key decision made by a character here.",
            "What is one theme that appears in this scene?",
            "How does the dialogue reveal the character's emotional state?"
        ],
        LA: [
            "Analyze how the dialogue builds tension in this scene. Provide specific evidence.",
            "Discuss how this scene contributes to the overall plot development of the play.",
            "Explain how a character’s actions here reflect their personality and long-term goals.",
            "Compare the relationship between the two main characters in this scene versus the previous act."
        ]
    };
    res.json(bank);
});

// POST /api/questions
router.post("/", async (req, res) => {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();

        const { text, type, sectionId, difficulty, createdBy, options, orderNumber } = req.body;

        // If no orderNumber provided, find the max and add 1
        let finalOrder = orderNumber;
        if (finalOrder === undefined) {
            const [maxRows] = await connection.execute(
                "SELECT COALESCE(MAX(OrderNumber), 0) as maxOrder FROM QuestionPool WHERE SectionID = ?",
                [sectionId]
            );
            finalOrder = maxRows[0].maxOrder + 1;
        }

        const [qResult] = await connection.execute(
            `INSERT INTO QuestionPool (SectionID, QuestionText, QuestionType, Difficulty, CreatedBy, OrderNumber)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [sectionId, text, type, difficulty || 1, createdBy || null, finalOrder]
        );

        const questionId = qResult.insertId;

        if (options && Array.isArray(options) && options.length > 0) {
            for (const opt of options) {
                await connection.execute(
                    "INSERT INTO QuestionOption (QuestionID, OptionText, IsCorrect) VALUES (?, ?, ?)",
                    [questionId, opt.text, opt.correct ? 1 : 0]
                );
            }
        }

        await connection.commit();
        res.status(201).json({ success: true, questionId });
    } catch (err) {
        await connection.rollback();
        console.error(err);
        res.status(500).json({ error: "Failed to save question" });
    } finally {
        connection.release();
    }
});

// PUT /api/questions/reorder
router.put("/reorder", async (req, res) => {
    console.log("Reorder request body received:", JSON.stringify(req.body));
    const { orders } = req.body;
    if (!orders || !Array.isArray(orders)) {
        console.error("Invalid/missing orders array in reorder request");
        return res.status(400).json({ error: "Invalid orders data" });
    }

    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        for (const item of orders) {
            const qid = parseInt(item.id);
            const ord = parseInt(item.orderNumber);
            
            if (isNaN(qid) || isNaN(ord)) {
                console.warn("Skipping invalid reorder item (NaN):", item);
                continue;
            }
            
            console.log(`Executing: UPDATE QuestionPool SET OrderNumber = ${ord} WHERE QuestionID = ${qid}`);
            await connection.execute(
                "UPDATE QuestionPool SET OrderNumber = ? WHERE QuestionID = ?",
                [ord, qid]
            );
        }
        await connection.commit();
        res.json({ success: true });
    } catch (err) {
        await connection.rollback();
        console.error(err);
        res.status(500).json({ error: err.message, body: req.body });
    } finally {
        connection.release();
    }
});

module.exports = router;
