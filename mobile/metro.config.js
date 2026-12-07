// Lets the app import the protocol file shared with the PC connector and relay
// (../shared), which lives outside this folder.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../shared')];
module.exports = config;
