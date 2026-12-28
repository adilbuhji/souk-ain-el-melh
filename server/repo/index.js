const config = require('../config');
module.exports = config.USE_SUPABASE ? require('./supabase') : require('./sqlite');
