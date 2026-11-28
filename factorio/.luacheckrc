-- luacheck's settings for control.lua (CI's factorio job): Lua 5.2, as Factorio runs it, with the globals Factorio
-- gives a control script. Not in the mod's zip (factorio-zip.sh leaves it out).
std = 'lua52'
-- `storage` is the mod's own saved table: a control script writes it.
globals = { 'storage' }
read_globals = {
  'script', 'game', 'defines', 'helpers', 'commands', 'rcon', 'remote', 'settings', 'rendering',
  'prototypes', 'log', 'serpent', 'localised_print', 'table_size',
}
max_line_length = false
