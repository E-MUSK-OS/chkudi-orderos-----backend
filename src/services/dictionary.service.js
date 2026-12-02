import {
  getDictionaryDataRepo,
  createDictionaryEntryRepo,
  deleteDictionaryEntryRepo,
} from "../repositories/dictionary.repository.js";

export const getDictionaryDataService = async (userId) =>
  getDictionaryDataRepo(userId);

export const createDictionaryEntryService = async (userId, payload) =>
  createDictionaryEntryRepo(userId, payload);

export const deleteDictionaryEntryService = async (userId, id) =>
  deleteDictionaryEntryRepo(userId, id);
