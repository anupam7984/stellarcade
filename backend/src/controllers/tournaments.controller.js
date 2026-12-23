/**
 * Controller for managing tournament-related API requests.
 */
const tournamentService = require('../services/tournament.service');

const getTournaments = async (req, res, next) => {
  try {
    const { items, nextCursor } = await tournamentService.listTournaments(req.query);
    if (nextCursor) res.set('X-Next-Cursor', nextCursor);
    res.status(200).json(items);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getTournaments,
};
