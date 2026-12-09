import { useState } from "preact/hooks";
import { currentServer } from "../network/client_transport";

export function ServerField() {
  const [value, setValue] = useState(currentServer);
  return <label>游戏服务器<input name="server" type="url" required value={value}
    spellcheck={false} autoCapitalize="none" onInput={e => setValue(e.currentTarget.value)}
    placeholder="http://192.168.1.10:8083"/></label>;
}
