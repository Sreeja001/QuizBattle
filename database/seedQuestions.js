
const db = require("./db");

const questionBank = {
    "General Knowledge": [
        ["What is the capital of India?", ["Mumbai", "New Delhi", "Chennai", "Kolkata"], 1],
        ["Which is the largest ocean?", ["Atlantic", "Indian", "Pacific", "Arctic"], 2],
        ["How many days are in a leap year?", ["364", "365", "366", "367"], 2],
        ["Which planet is known as the Red Planet?", ["Venus", "Mars", "Jupiter", "Saturn"], 1],
        ["What is the national animal of India?", ["Lion", "Tiger", "Elephant", "Leopard"], 1],
        ["Which is the largest continent?", ["Africa", "Europe", "Asia", "Australia"], 2],
        ["How many colours are in a rainbow?", ["5", "6", "7", "8"], 2],
        ["Which country is famous for the Eiffel Tower?", ["Italy", "France", "Germany", "Spain"], 1],
        ["What is the currency of Japan?", ["Dollar", "Euro", "Yen", "Rupee"], 2],
        ["Which is the fastest land animal?", ["Lion", "Horse", "Cheetah", "Tiger"], 2]
    ],

    "Aptitude": [
        ["What is 25% of 200?", ["25", "40", "50", "75"], 2],
        ["What is 15 + 27?", ["32", "42", "52", "40"], 1],
        ["A dozen contains how many items?", ["10", "11", "12", "15"], 2],
        ["What is 100 divided by 4?", ["20", "25", "30", "40"], 1],
        ["If one pen costs ₹10, what do 5 pens cost?", ["₹25", "₹40", "₹50", "₹60"], 2],
        ["What is the next number: 2, 4, 6, 8, ?", ["9", "10", "11", "12"], 1],
        ["What is 5 squared?", ["10", "15", "20", "25"], 3],
        ["How many minutes are in 2 hours?", ["60", "90", "120", "180"], 2],
        ["What is 50% of 80?", ["20", "30", "40", "50"], 2],
        ["If a car travels 60 km in one hour, how far in 2 hours?", ["60 km", "90 km", "100 km", "120 km"], 3]
    ],

    "Reasoning": [
        ["Find the odd one out.", ["Apple", "Mango", "Carrot", "Banana"], 2],
        ["Complete the series: A, B, C, D, ?", ["E", "F", "G", "H"], 0],
        ["Which number is different?", ["2", "4", "6", "9"], 3],
        ["If today is Monday, what day is tomorrow?", ["Sunday", "Tuesday", "Wednesday", "Friday"], 1],
        ["Which shape has three sides?", ["Square", "Circle", "Triangle", "Rectangle"], 2],
        ["Complete: 5, 10, 15, 20, ?", ["22", "25", "30", "35"], 1],
        ["Which is the odd one out?", ["Dog", "Cat", "Cow", "Rose"], 3],
        ["Which direction is opposite to North?", ["East", "West", "South", "North-East"], 2],
        ["If all roses are flowers, a rose is a?", ["Tree", "Flower", "Fruit", "Vegetable"], 1],
        ["Complete the series: 1, 3, 5, 7, ?", ["8", "9", "10", "11"], 1]
    ],

    "Mathematics": [
        ["What is 12 × 5?", ["50", "55", "60", "65"], 2],
        ["What is 144 divided by 12?", ["10", "11", "12", "14"], 2],
        ["What is the square root of 81?", ["7", "8", "9", "10"], 2],
        ["What is 30 + 45?", ["65", "70", "75", "80"], 2],
        ["How many degrees are in a right angle?", ["45", "60", "90", "180"], 2],
        ["What is 9 × 9?", ["72", "81", "90", "99"], 1],
        ["What is 1/2 expressed as a percentage?", ["25%", "40%", "50%", "75%"], 2],
        ["What is the perimeter of a square with side 4 cm?", ["8 cm", "12 cm", "16 cm", "20 cm"], 2],
        ["What is 200 - 85?", ["105", "115", "125", "135"], 1],
        ["What is 7 cubed?", ["49", "147", "343", "729"], 2]
    ],

    "Science": [
        ["Which gas do humans need to breathe?", ["Nitrogen", "Oxygen", "Carbon dioxide", "Hydrogen"], 1],
        ["What is the chemical formula of water?", ["CO2", "O2", "H2O", "NaCl"], 2],
        ["Which organ pumps blood?", ["Brain", "Lungs", "Heart", "Kidney"], 2],
        ["What is the closest star to Earth?", ["Sirius", "Sun", "Polaris", "Vega"], 1],
        ["Which part of a plant absorbs water?", ["Flower", "Leaf", "Root", "Fruit"], 2],
        ["How many bones are in an adult human body?", ["106", "206", "306", "406"], 1],
        ["Which force pulls objects towards Earth?", ["Magnetism", "Friction", "Gravity", "Pressure"], 2],
        ["What is the boiling point of water at sea level?", ["50°C", "75°C", "100°C", "150°C"], 2],
        ["Which vitamin is produced when skin is exposed to sunlight?", ["Vitamin A", "Vitamin B", "Vitamin C", "Vitamin D"], 3],
        ["Which planet is famous for its rings?", ["Mercury", "Earth", "Saturn", "Mars"], 2]
    ],

    "Social Studies": [
        ["Who is known as the Father of the Indian Constitution?", ["Mahatma Gandhi", "B. R. Ambedkar", "Jawaharlal Nehru", "Sardar Patel"], 1],
        ["How many states are there in India?", ["26", "27", "28", "29"], 2],
        ["What is the capital of Telangana?", ["Warangal", "Hyderabad", "Karimnagar", "Nizamabad"], 1],
        ["Which is the largest democracy in the world?", ["India", "Japan", "Canada", "Brazil"], 0],
        ["What is the lower house of India's Parliament called?", ["Rajya Sabha", "Lok Sabha", "Vidhan Parishad", "Supreme Court"], 1],
        ["Which river is often called the Ganga of the South?", ["Krishna", "Godavari", "Kaveri", "Narmada"], 1],
        ["What is the national currency of India?", ["Dollar", "Rupee", "Pound", "Yen"], 1],
        ["Which body makes laws for India at the national level?", ["Parliament", "Police", "Election Commission", "Supreme Court"], 0],
        ["How often are general elections normally held in India?", ["Every 2 years", "Every 3 years", "Every 5 years", "Every 10 years"], 2],
        ["Which is the highest court in India?", ["High Court", "District Court", "Supreme Court", "Family Court"], 2]
    ],

    "History": [
        ["Who was the first Prime Minister of India?", ["Mahatma Gandhi", "Jawaharlal Nehru", "Sardar Patel", "Rajendra Prasad"], 1],
        ["In which year did India gain independence?", ["1942", "1945", "1947", "1950"], 2],
        ["Who was the first Mughal emperor in India?", ["Akbar", "Babur", "Humayun", "Shah Jahan"], 1],
        ["Who led the Salt March in 1930?", ["Subhas Chandra Bose", "Bhagat Singh", "Mahatma Gandhi", "Bal Gangadhar Tilak"], 2],
        ["Who built the Taj Mahal?", ["Akbar", "Shah Jahan", "Aurangzeb", "Babur"], 1],
        ["In which year did the Quit India Movement begin?", ["1920", "1930", "1942", "1947"], 2],
        ["Who was the first President of India?", ["Rajendra Prasad", "S. Radhakrishnan", "Zakir Husain", "V. V. Giri"], 0],
        ["Who is popularly known as Netaji?", ["Jawaharlal Nehru", "Subhas Chandra Bose", "Bhagat Singh", "Lala Lajpat Rai"], 1],
        ["Which ancient civilization developed around the Indus River?", ["Roman", "Indus Valley", "Greek", "Egyptian"], 1],
        ["Who was the queen of Jhansi during the Indian Rebellion of 1857?", ["Rani Durgavati", "Rani Lakshmibai", "Razia Sultan", "Ahilyabai Holkar"], 1]
    ]
};

const insertQuestion = db.prepare(`
    INSERT INTO questions
    (question_text, options_json, correct_option, category, difficulty, created_by)
    SELECT
        @question,
        @options,
        @correct,
        @category,
        'easy',
        'seed'
    WHERE NOT EXISTS (
        SELECT 1 FROM questions
        WHERE question_text = @question
          AND category = @category
          AND difficulty = 'easy'
    )
`);

const insertMany = db.transaction(() => {
    let inserted = 0;

    for (const [category, questions] of Object.entries(questionBank)) {
        for (const [question, options, correct] of questions) {
            const result = insertQuestion.run({
                question,
                options: JSON.stringify(options),
                correct,
                category
            });

            inserted += result.changes;
        }
    }

    return inserted;
});

try {
    const inserted = insertMany();

    const total = db.prepare(`
        SELECT COUNT(*) AS count
        FROM questions
        WHERE difficulty = 'easy'
    `).get().count;

    console.log("Question bank seeding completed!");
    console.log("New questions inserted:", inserted);
    console.log("Total Easy questions in database:", total);
    console.log("Categories seeded:", Object.keys(questionBank).length);

} catch (error) {
    console.error("Question seeding failed:", error.message);
    process.exitCode = 1;
}
