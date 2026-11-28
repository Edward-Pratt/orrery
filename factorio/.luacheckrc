-- luacheck's settings for control.lua (CI's factorio job): Lua 5.2, as Factorio runs it, with the globals Factorio
-- gives a control script. Not in the mod's zip (factorio-zip.sh leaves it out).
std = 'lua52'
read_globals = {
  'script', 'game', 'defines', 'storage', 'helpers', 'commands', 'rcon', 'remote', 'settings', 'rendering',
  'prototypes', 'log', 'serpent', 'localised_print', 'table_size',
}
max_line_length = false
