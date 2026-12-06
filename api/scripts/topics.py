"""The topics of the themed word sets (Vocabulary > Word sets > Topics): id, English and Vietnamese names, what belongs there (for the
model that sorts the words, scripts/classify_topics.py) and the icon of the set's card (a Phosphor icon name, without "ph-").

The order is the order of the cards: everyday life first, then the wider world, then study and work."""

TOPICS: list[dict] = [
    {"id": "family", "en": "Family and friends", "vi": "Gia đình và bạn bè", "icon": "users-three", "about": "family members, relatives, friends, relationships, marriage, children, growing up"},
    {"id": "body", "en": "The body", "vi": "Cơ thể", "icon": "hand", "about": "parts of the body, the senses, physical actions of the body"},
    {"id": "health", "en": "Health and the doctor", "vi": "Sức khoẻ và đi khám", "icon": "first-aid-kit", "about": "illness, injuries, symptoms, medicine, doctors, hospitals, fitness and diet for health"},
    {"id": "feelings", "en": "Feelings", "vi": "Cảm xúc", "icon": "smiley", "about": "emotions and moods: happy, angry, afraid, proud, worried, love, hate"},
    {"id": "personality", "en": "Personality and behaviour", "vi": "Tính cách và cách cư xử", "icon": "user-focus", "about": "character traits and behaviour: kind, lazy, honest, selfish, polite, rude"},
    {"id": "clothes", "en": "Clothes and appearance", "vi": "Quần áo và ngoại hình", "icon": "t-shirt", "about": "clothes, shoes, accessories, fashion, how people look: tall, pretty, hair, beard"},
    {"id": "food", "en": "Food and cooking", "vi": "Đồ ăn và nấu nướng", "icon": "cooking-pot", "about": "food, ingredients, fruit, vegetables, meals, cooking, kitchen tools, tastes"},
    {"id": "eating-out", "en": "Cafés and restaurants", "vi": "Quán cà phê và nhà hàng", "icon": "coffee", "about": "drinks, ordering, menus, waiters, bills, tips, eating out"},
    {"id": "home", "en": "House and home", "vi": "Nhà cửa", "icon": "house", "about": "rooms, furniture, household objects, renting, neighbours, housework"},
    {"id": "daily", "en": "Daily routine", "vi": "Sinh hoạt hằng ngày", "icon": "alarm", "about": "everyday routine: wake up, shower, commute, sleep, chores, habits"},
    {"id": "shopping", "en": "Shopping and money", "vi": "Mua sắm và tiền bạc", "icon": "shopping-bag", "about": "shops, buying, prices, payment, cash, discounts, receipts, personal money"},
    {"id": "city", "en": "Around town", "vi": "Quanh thành phố", "icon": "buildings", "about": "places and buildings in a town, streets, services, the post office, the bank as a place"},
    {"id": "transport", "en": "Transport and directions", "vi": "Giao thông và chỉ đường", "icon": "bus", "about": "vehicles, roads, traffic, driving, public transport, asking and giving directions"},
    {"id": "travel", "en": "Travel and holidays", "vi": "Du lịch và kỳ nghỉ", "icon": "airplane-tilt", "about": "trips, airports, flights, luggage, passports, tourism, sightseeing, holidays"},
    {"id": "hotel", "en": "Hotels", "vi": "Khách sạn", "icon": "bed", "about": "hotels, booking a room, reception, check-in, accommodation"},
    {"id": "nature", "en": "Nature", "vi": "Thiên nhiên", "icon": "tree", "about": "landscape, plants, the sea, mountains, rivers, the countryside, space and the planets"},
    {"id": "animals", "en": "Animals", "vi": "Động vật", "icon": "paw-print", "about": "animals, pets, birds, insects, fish, farm animals"},
    {"id": "weather", "en": "Weather and seasons", "vi": "Thời tiết và các mùa", "icon": "cloud-sun", "about": "weather, temperature, seasons, natural disasters"},
    {"id": "environment", "en": "The environment", "vi": "Môi trường", "icon": "leaf", "about": "pollution, climate change, recycling, energy, conservation"},
    {"id": "time", "en": "Time and dates", "vi": "Thời gian", "icon": "calendar", "about": "days, months, times of day, frequency, schedules, periods of time"},
    {"id": "quantity", "en": "Numbers, sizes and amounts", "vi": "Số lượng và kích thước", "icon": "ruler", "about": "numbers, measurements, size, shape, amounts, comparing quantities"},
    {"id": "describing", "en": "Describing things", "vi": "Miêu tả sự vật", "icon": "palette", "about": "adjectives for things: colour, texture, quality, age, condition (not people's character)"},
    {"id": "objects", "en": "Objects and materials", "vi": "Đồ vật và chất liệu", "icon": "cube", "about": "everyday objects, tools, containers, materials such as wood, metal, plastic"},
    {"id": "actions", "en": "Everyday actions", "vi": "Hành động thường ngày", "icon": "person-simple-run", "about": "common physical actions and movement verbs: carry, push, throw, climb, hold"},
    {"id": "hobbies", "en": "Hobbies and free time", "vi": "Sở thích và thời gian rảnh", "icon": "puzzle-piece", "about": "hobbies, games, parties, going out, leisure"},
    {"id": "sport", "en": "Sport", "vi": "Thể thao", "icon": "soccer-ball", "about": "sports, teams, matches, training, competitions, sports equipment"},
    {"id": "arts", "en": "Music, film and the arts", "vi": "Âm nhạc, phim ảnh và nghệ thuật", "icon": "film-slate", "about": "music, films, theatre, painting, books, literature, performing"},
    {"id": "communication", "en": "Talking and communicating", "vi": "Nói chuyện và giao tiếp", "icon": "chat-circle-dots", "about": "verbs and nouns of speaking and writing: say, explain, argue, apologise, message, conversation"},
    {"id": "thinking", "en": "Thinking and opinions", "vi": "Suy nghĩ và quan điểm", "icon": "lightbulb", "about": "thinking, believing, deciding, opinions, ideas, agreeing, reasons"},
    {"id": "school", "en": "School and studying", "vi": "Trường học và việc học", "icon": "graduation-cap", "about": "school, university, subjects, exams, classes, learning, teachers and students"},
    {"id": "work", "en": "Jobs and the workplace", "vi": "Nghề nghiệp và nơi làm việc", "icon": "briefcase", "about": "jobs and occupations, applying for a job, interviews, colleagues, offices, salary, careers"},
    {"id": "business", "en": "Business and meetings", "vi": "Kinh doanh và họp hành", "icon": "presentation-chart", "about": "companies, management, meetings, sales, marketing, customers, contracts, negotiations"},
    {"id": "finance", "en": "Finance and the economy", "vi": "Tài chính và kinh tế", "icon": "bank", "about": "banking, investment, tax, economy, trade, profit, loans, budgets"},
    {"id": "technology", "en": "Technology and the internet", "vi": "Công nghệ và internet", "icon": "laptop", "about": "computers, phones, the internet, software, devices, social media as technology"},
    {"id": "media", "en": "News and media", "vi": "Tin tức và truyền thông", "icon": "newspaper", "about": "newspapers, TV, journalism, advertising, reporting, broadcasting"},
    {"id": "science", "en": "Science", "vi": "Khoa học", "icon": "flask", "about": "science, research, experiments, chemistry, physics, biology, maths"},
    {"id": "society", "en": "Society and politics", "vi": "Xã hội và chính trị", "icon": "users", "about": "government, elections, politics, social issues, religion, history, war and peace"},
    {"id": "law", "en": "Law and crime", "vi": "Pháp luật và tội phạm", "icon": "scales", "about": "crime, police, courts, laws, rights, punishment"},
    {"id": "world", "en": "Countries and the world", "vi": "Các nước và thế giới", "icon": "globe-hemisphere-west", "about": "countries, nationalities, languages, continents, cultures"},
]

BY_ID = {t["id"]: t for t in TOPICS}
