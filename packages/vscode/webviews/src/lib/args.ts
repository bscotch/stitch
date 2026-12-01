export interface Arg {
	flag?: string;
	value?: string;
}
export function parseArg(arg: string): Arg {
	const parts = arg.match(/^(?<flag>--\w*)(?:=(?<value>.*))?$/)?.groups;
	return parts ? { flag: parts.flag, value: parts.value } : { value: arg };
}
