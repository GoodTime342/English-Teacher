"""Hand-written starter content (from the Talkwise design). The importers add the bulk of the data."""

SCENARIOS = [
    {"id": "cafe", "title": "Ordering at a café", "level": "B1", "minutes": 8, "description": "Polite requests and small talk with a barista.", "goal": "Order a drink and a snack, and ask for a refill.", "opener": "Hi! Welcome to Blue Door Café. What can I get for you today?", "targets": ["would like", "to go", "refill", "receipt"], "replies": ["Of course. What size would you like, and is that for here or to go?", "Good choice. Would you like anything to eat with it?", "One croissant, coming up. Anything else, or shall I ring you up?", "That comes to six fifty. Do you need a receipt?", "Have a great evening! Come back soon!"]},
    {"id": "intro", "title": "Introducing yourself", "level": "A1", "minutes": 5, "description": "Name, job, hometown and hobbies.", "goal": "Introduce yourself in four sentences.", "opener": "Hi! I'm Emma, your English teacher. What's your name, and where are you from?", "targets": ["from", "work as", "enjoy", "nice to meet you"]},
    {"id": "directions", "title": "Asking for directions", "level": "A2", "minutes": 6, "description": "Find a station, a bank or a pharmacy.", "goal": "Ask the way and repeat the directions back.", "opener": "You look a little lost. Can I help you find somewhere?", "targets": ["turn left", "straight", "block", "opposite"]},
    {"id": "interview", "title": "Job interview", "level": "B2", "minutes": 12, "description": "Talk about experience, strengths and goals.", "goal": "Answer three common interview questions.", "opener": "Thanks for coming in. Could you start by telling me about yourself?", "targets": ["responsible for", "achieve", "strength", "deadline"]},
    {"id": "hotel", "title": "Booking a hotel room", "level": "B1", "minutes": 8, "description": "Dates, prices and special requests.", "goal": "Reserve a room for two nights.", "opener": "Good afternoon, Grand Hotel. How can I help you today?", "targets": ["reservation", "available", "rate", "check out"]},
    {"id": "remote", "title": "Debating remote work", "level": "C1", "minutes": 15, "description": "Defend a position and respond to counterpoints.", "goal": "Argue one side for five minutes.", "opener": "Let's debate: should remote work be the default? Give me your opening argument.", "targets": ["flexibility", "on the other hand", "productivity", "whereas"]},
]

PLACEMENT_QUESTIONS = [
    {"position": 1, "prompt": "She ___ to the market every Saturday.", "options": ["go", "goes", "going", "gone"], "answer": 1},
    {"position": 2, "prompt": "If I ___ more time, I would learn another language.", "options": ["have", "had", "will have", "am having"], "answer": 1},
    {"position": 3, "prompt": 'Choose the closest meaning of "reluctant".', "options": ["eager", "unwilling", "careless", "curious"], "answer": 1},
    {"position": 4, "prompt": "By the time we arrived, the film ___.", "options": ["already started", "has already started", "had already started", "was already start"], "answer": 2},
]

VOCAB = [
    {"word": "refill", "pos": "noun", "level": "B1", "phonetic": "/ˈriːfɪl/", "definition": "Another serving of the same drink.", "example": "Could I get a refill, please?"},
    {"word": "receipt", "pos": "noun", "level": "A2", "phonetic": "/rɪˈsiːt/", "definition": "A paper showing what you paid.", "example": "Do you need a receipt?"},
    {"word": "reluctant", "pos": "adjective", "level": "B2", "phonetic": "/rɪˈlʌktənt/", "definition": "Not willing to do something.", "example": "She was reluctant to leave."},
    {"word": "deadline", "pos": "noun", "level": "B1", "phonetic": "/ˈdedlaɪn/", "definition": "The latest time to finish something.", "example": "The deadline is Friday."},
    {"word": "flexibility", "pos": "noun", "level": "B2", "phonetic": "/ˌfleksəˈbɪləti/", "definition": "Ability to change easily.", "example": "Remote work gives me flexibility."},
]
